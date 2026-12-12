// FULCRUM card / enemy audits on top of bot-sweep.ts. Nothing under src/ is edited.
//
//   npx tsx scripts/audit.ts maxed   [--seeds 30] [--at 300] [--jobs 4]   every card maxed at t=at: idle vs movers
//   npx tsx scripts/audit.ts weapons [--seeds 30] [--policies baitDash,kite]  each weapon forced to max at t=0
//   npx tsx scripts/audit.ts rules   [--seeds 30] [--policies baitDash,kite]  each rule / cursed card forced at t=0
//   npx tsx scripts/audit.ts enemies [--seeds 30]                          who hurts / who falls, idle vs movers
//
// "survived" = seconds lived after the start time; the run is won at t=600.

import { CARDS } from '../src/sim/rules';
import { KINDS } from '../src/sim/sim';
import { Config, Job, RunResult, runJobs, med, quant } from './bot-sweep';

function parseArgs(argv: string[]) {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? '1' : argv[++i];
  return a;
}

const mode = process.argv[2] ?? 'maxed';
const a = parseArgs(process.argv.slice(3));
const seeds = +(a.seeds ?? 30);
const jobs = +(a.jobs ?? 4);
const f1 = (v: number) => v.toFixed(1);
const pct = (v: number) => (v * 100).toFixed(0) + '%';
const KN = ['light', 'medium', 'heavy', 'boss', 'spitter', 'charger', 'clinger'];

function jobsFor(cfgs: Config[], pols: string[]): Job[] {
  const out: Job[] = [];
  for (const cfg of cfgs) for (const p of pols) for (let k = 0; k < seeds; k++) out.push({ cfg, policy: p, seed: 1000 + k * 7919, tmax: 600 });
  return out;
}

interface Row { cfg: string; policy: string; n: number; sMed: number; p25: number; p75: number; wins: number; ob: number; kills: number; obShare: number; lvl: number; dmgMin: number; nan: number }
function row(rs: RunResult[], cfg: string, policy: string): Row {
  const r = rs.filter((x) => x.config === cfg && x.policy === policy);
  const ob = r.reduce((s, x) => s + x.xpOB, 0), kx = r.reduce((s, x) => s + x.xpKill, 0);
  const sv = r.map((x) => x.survived);
  return {
    cfg, policy, n: r.length, sMed: med(sv), p25: quant(sv, 0.25), p75: quant(sv, 0.75), wins: r.filter((x) => x.won).length,
    ob: med(r.map((x) => (x.overboard / Math.max(x.survived, 1)) * 60)), kills: med(r.map((x) => (x.kills / Math.max(x.survived, 1)) * 60)),
    obShare: ob + kx > 0 ? ob / (ob + kx) : 0, lvl: med(r.map((x) => x.level)), dmgMin: med(r.map((x) => x.dmgPerMin)), nan: r.filter((x) => x.nan).length,
  };
}
const HEAD = '| config | policy | survived med [p25–p75] s | wins | overboards/min | kills/min | XP from overboard | level med | HP lost/min |';
const SEP = '|---|---|---|---|---|---|---|---|---|';
const fmt = (r: Row, base?: Row) =>
  `| ${r.cfg} | ${r.policy} | ${f1(r.sMed)} [${f1(r.p25)}–${f1(r.p75)}]${base && base !== r ? ` (${r.sMed >= base.sMed ? '+' : ''}${f1(r.sMed - base.sMed)})` : ''} | ${r.wins}/${r.n} | ${f1(r.ob)} | ${f1(r.kills)} | ${pct(r.obShare)} | ${r.lvl} | ${r.dmgMin.toFixed(0)} |`;

function nanReport(rs: RunResult[]) {
  const bad = rs.filter((x) => x.nan);
  console.log(bad.length ? `\nNON-FINITE STATE in ${bad.length} runs: ${bad.slice(0, 5).map((x) => `${x.config}/${x.policy}/${x.seed}: ${x.nan}`).join('; ')}` : `\nnon-finite state check: clean (${rs.length} runs)`);
}

async function main() {
  const t0 = Date.now();
  if (mode === 'maxed') {
    const at = +(a.at ?? 300);
    const pols = (a.policies ?? 'idle,parkPivot,kite,baitDash,orbitRim').split(',');
    const cfg: Config = {
      name: `maxed@${at}${a.lvl1 ? '-lvl1' : ''}${a.nomend ? '-nomend' : ''}${a.nododge ? '-nododge' : ''}`,
      start: { time: at, maxOut: true, realLevel: !a.lvl1 }, ban: a.nomend ? ['mend'] : undefined, noDodge: !!a.nododge,
    };
    const rs = await runJobs(jobsFor([cfg], pols), jobs);
    console.log(`maxed: every card maxed at t=${at}s, ${seeds} seeds, react 8 (run ends/wins at t=600 → max survival ${600 - at}s). wall ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
    console.log(HEAD); console.log(SEP);
    const rows = pols.map((p) => row(rs, cfg.name, p));
    const idle = rows.find((r) => r.policy === 'idle')!;
    for (const r of rows) console.log(fmt(r, idle));
    const movers = rows.filter((r) => r.policy !== 'idle');
    const worstMover = movers.reduce((x, y) => (y.sMed < x.sMed ? y : x));
    const pass = movers.every((m) => m.sMed >= 1.25 * idle.sMed);
    console.log(`\n[${pass ? 'PASS' : 'FAIL'}] every mover survives >= 1.25x idle (idle ${f1(idle.sMed)} s; worst mover ${worstMover.policy} ${f1(worstMover.sMed)} s = ${(worstMover.sMed / idle.sMed).toFixed(2)}x)`);
    for (const p of pols) {
      const c: Record<string, number> = {};
      for (const x of rs.filter((x) => x.policy === p)) c[x.cause] = (c[x.cause] ?? 0) + 1;
      console.log(`  ${p} death causes: ${Object.entries(c).map(([k, v]) => `${k}:${v}`).join(' ')}`);
    }
    // per-kind damage for idle vs best mover
    for (const p of ['idle', 'baitDash']) {
      const r = rs.filter((x) => x.policy === p);
      const tot: Record<string, number> = {};
      for (const x of r) for (const [k, v] of Object.entries(x.dmgBySrc)) tot[k] = (tot[k] ?? 0) + v;
      const all = Object.values(tot).reduce((s, v) => s + v, 0);
      console.log(`  ${p} HP lost by source: ${Object.entries(tot).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k === 'orb' ? 'spit-orb' : k === '5L' ? 'charger-lunge' : KN[+k]} ${pct(v / all)}`).join(', ')}`);
    }
    nanReport(rs);
    return;
  }

  if (mode === 'weapons' || mode === 'rules') {
    const pols = (a.policies ?? 'baitDash,kite').split(',');
    const weapons = CARDS.filter((c) => c.kind === 'weapon');
    let cfgs: Config[];
    if (mode === 'weapons') {
      // isolate: random picks never offer weapons; one weapon is forced to max at t=0
      cfgs = [
        { name: 'normal-picks' },
        { name: 'no-weapons', ban: ['weapon'] },
        ...weapons.map((w) => ({ name: `+${w.id}`, ban: ['weapon'], start: { force: { [w.id]: w.max } } })),
      ];
    } else {
      const ids = CARDS.filter((c) => c.kind === 'rule' || c.kind === 'cursed').map((c) => c.id);
      cfgs = [
        { name: 'normal-picks', ban: ids },
        ...ids.map((id) => ({ name: `+${id}`, ban: ids, start: { force: { [id]: CARDS.find((c) => c.id === id)!.max } } })),
      ];
    }
    const rs = await runJobs(jobsFor(cfgs, pols), jobs);
    console.log(`${mode}: ${seeds} seeds, wall ${((Date.now() - t0) / 1000).toFixed(0)}s. ${mode === 'weapons' ? 'Rows "+X": weapon X at max from t=0, random picks exclude all weapons; compare to "no-weapons".' : 'Rows "+X": card X forced at max from t=0; random picks exclude all rule/cursed cards; compare to "normal-picks" (same ban, nothing forced).'}\n`);
    for (const p of pols) {
      console.log(`policy ${p}:\n`);
      console.log(HEAD); console.log(SEP);
      const base = row(rs, mode === 'weapons' ? 'no-weapons' : 'normal-picks', p);
      for (const c of cfgs) console.log(fmt(row(rs, c.name, p), base));
      console.log('');
    }
    nanReport(rs);
    return;
  }

  if (mode === 'enemies') {
    const pols = (a.policies ?? 'idle,baitDash,kite').split(',');
    const cfgs: Config[] = [{ name: 'normal' }, { name: 'maxed@300', start: { time: 300, maxOut: true, realLevel: true } }];
    const rs = await runJobs(jobsFor(cfgs, pols), jobs);
    console.log(`enemies: ${seeds} seeds, wall ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
    console.log('| config | policy | survived med | HP lost by source (share) | overboard / spawned by kind | charger overboards during lunge |');
    console.log('|---|---|---|---|---|---|');
    for (const c of cfgs) for (const p of pols) {
      const r = rs.filter((x) => x.config === c.name && x.policy === p);
      const tot: Record<string, number> = {};
      for (const x of r) for (const [k, v] of Object.entries(x.dmgBySrc)) tot[k] = (tot[k] ?? 0) + v;
      const all = Object.values(tot).reduce((s, v) => s + v, 0) || 1;
      const dmg = Object.entries(tot).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k === 'orb' ? 'spit-orb' : k === '5L' ? 'chg-lunge' : KN[+k]} ${pct(v / all)}`).join(', ');
      const ob = KINDS.map((_, k) => r.reduce((s, x) => s + x.obByKind[k], 0));
      const sp = KINDS.map((_, k) => r.reduce((s, x) => s + x.spawnByKind[k], 0));
      const obs = KN.map((n, k) => (sp[k] ? `${n} ${pct(ob[k] / sp[k])}` : '')).filter(Boolean).join(', ');
      const lunge = r.reduce((s, x) => s + x.lungeOB, 0);
      console.log(`| ${c.name} | ${p} | ${f1(med(r.map((x) => x.survived)))} | ${dmg} | ${obs} | ${lunge}/${ob[5]} (${pct(ob[5] ? lunge / ob[5] : 0)}) |`);
    }
    nanReport(rs);
    return;
  }
  console.log('unknown mode ' + mode);
}

main();
