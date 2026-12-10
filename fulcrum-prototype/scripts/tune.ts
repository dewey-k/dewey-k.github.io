// FULCRUM tuning sweep: runs every policy in bot-sweep.ts over a list of
// parameter configs and prints one compact row per config.
//
//   npx tsx scripts/tune.ts [--stage coarse|<name>] [--seeds 10] [--tmax 600] [--jobs 4] [--detail]
//
// Configs only change public Sim fields / KINDS at runtime; nothing under src/ is edited.

import {
  Config, Job, runJobs, REACT_DEFAULT, summarise, table, degeneracy, med, POLICY_NAMES, RunResult,
} from './bot-sweep';

const B: Config = { name: 'baseline' };

/** Steady-state downhill slide speed of an enemy at full tilt, relative to light-enemy chase speed. */
export function slideRatio(c: Config): number {
  const g = c.sim?.gravity ?? 430, fr = c.sim?.baseFriction ?? 6, mt = c.sim?.maxTilt ?? 0.55;
  const sp = c.kinds?.[0]?.speed ?? 64;
  return (g * mt) / fr / sp;
}

function cfg(name: string, sim: Record<string, number>, kinds?: Config['kinds']): Config {
  return { name, sim, kinds };
}

const STAGES: Record<string, Config[]> = {
  // 1-D probes around the baseline
  coarse: [
    B,
    cfg('g700', { gravity: 700 }),
    cfg('g900', { gravity: 900 }),
    cfg('g1200', { gravity: 1200 }),
    cfg('fr4', { baseFriction: 4 }),
    cfg('fr3', { baseFriction: 3 }),
    cfg('tilt0.75', { maxTilt: 0.75 }),
    cfg('ballast30', { ballast: 30 }),
    cfg('gain2.5', { tiltGain: 2.5 }),
    cfg('resp4', { tiltResponse: 4 }),
  ],
  // combinations around the promising region (filled in after coarse)
  combo: [
    cfg('g900', { gravity: 900 }),
    cfg('g900 b40', { gravity: 900, ballast: 40 }),
    cfg('g900 gain2.2', { gravity: 900, tiltGain: 2.2 }),
    cfg('g900 b40 gain2.2', { gravity: 900, ballast: 40, tiltGain: 2.2 }),
    cfg('g800 fr5', { gravity: 800, baseFriction: 5 }),
    cfg('g800 fr5 b40', { gravity: 800, baseFriction: 5, ballast: 40 }),
    cfg('g1000 b50', { gravity: 1000, ballast: 50 }),
    cfg('g900 t0.65', { gravity: 900, maxTilt: 0.65 }),
  ],
};

function parseArgs(argv: string[]) {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? '1' : argv[++i];
  return a;
}

/** Ad-hoc configs from the CLI: --cfgs "name:gravity=900,ballast=40;name2:..." (kinds via k0.speed=60) */
function parseCfgs(s: string): Config[] {
  return s.split(';').filter(Boolean).map((part) => {
    const [name, body] = part.split(':');
    const c: Config = { name, sim: {} };
    for (const kv of (body ?? '').split(',').filter(Boolean)) {
      const [k, v] = kv.split('=');
      const m = /^k(\d)\.(\w+)$/.exec(k);
      if (m) (((c.kinds ??= {})[+m[1]] ??= {}) as any)[m[2]] = +v;
      else if (k === 'spawnR' || k === 'spawnUphill') (c.mods ??= {})[k] = +v;
      else c.sim![k] = +v;
    }
    return c;
  });
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const seeds = +(a.seeds ?? 10), tmax = +(a.tmax ?? 600), jobs = +(a.jobs ?? 4);
  const pols = (a.policies ?? POLICY_NAMES.join(',')).split(',');
  const cfgs = a.cfgs ? parseCfgs(a.cfgs) : STAGES[a.stage ?? 'coarse'];
  const list: Job[] = [];
  for (const c of cfgs) for (const p of pols) for (let k = 0; k < seeds; k++) list.push({ cfg: c, policy: p, seed: 1000 + k * 7919, tmax, react: +(a.react ?? REACT_DEFAULT) });
  const t0 = Date.now();
  const rs = await runJobs(list, jobs);
  console.log(`react=${a.react ?? REACT_DEFAULT} seeds=${seeds} tmax=${tmax} wall=${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`\n| config | slide ratio | ${pols.map((p) => p + ' med s').join(' | ')} | HP lost/min med (park/kite/bait) | bait OB-XP agg/med | bait fresh-spawn falls | bait max lvl/3s | bait fell | all-policy fell | wins (bait) | degeneracy |`);
  console.log(`|---|---|${pols.map(() => '---').join('|')}|---|---|---|---|---|---|---|---|`);
  for (const c of cfgs) {
    const r = rs.filter((x) => x.config === c.name);
    const sums = pols.map((p) => summarise(r, p));
    const bait = sums.find((s) => s.policy === 'baitDash');
    const v = degeneracy(sums);
    const fell = r.filter((x) => x.cause === 'fell').length;
    const baitFell = r.filter((x) => x.policy === 'baitDash' && x.cause === 'fell').length;
    console.log(
      `| ${c.name} | ${slideRatio(c).toFixed(2)} | ${sums.map((s) => `${s.tMed.toFixed(0)}`).join(' | ')} | ${['parkPivot', 'kite', 'baitDash'].map((p) => sums.find((x) => x.policy === p)?.dmgMed.toFixed(0) ?? '-').join('/')} | ${bait ? `${(bait.obShareAgg * 100).toFixed(0)}% / ${(bait.obShareMed * 100).toFixed(0)}%` : '-'} | ${bait ? (bait.freshFall * 100).toFixed(0) + '%' : '-'} | ${bait?.lvlJumpMed ?? '-'} | ${baitFell} | ${fell}/${r.length} | ${bait?.wins ?? '-'} | ${v.pass ? 'PASS' : 'FAIL'} |`,
    );
    if (a.detail) { console.log('\n' + table(sums) + '\n' + v.lines.join('\n') + '\n'); }
  }
  if (a.json) console.log(JSON.stringify(rs));
}

main();
