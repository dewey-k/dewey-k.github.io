// FULCRUM headless perf: ms per sim step in stress mode (sim.stressCount = N).
//
//   npx tsx scripts/perf.ts [--counts 500,1000,1500,2400] [--steps 1200] [--warm 300]
//
// Reports mean / p50 / p95 / max ms per step and a per-phase breakdown obtained
// by wrapping Sim's (TS-private) update methods at runtime. Nothing under src/ is edited.

import { Sim } from '../src/sim/sim';

const PHASES = ['updateTilt', 'spawn', 'updatePlayer', 'buildGrid', 'updateEnemies', 'updateWeapon', 'updateBolts', 'updateGems'] as const;

function parseArgs(argv: string[]) {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1] ?? '1', i++;
  return a;
}

const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

function bench(n: number, steps: number, warm: number, scenario: 'still' | 'circle' | 'loaded', phased: boolean) {
  const s = new Sim(42);
  s.stressCount = n;
  if (scenario === 'loaded') { // late-run weapon loadout: more bolts + shockwave
    for (const c of ['multi', 'multi', 'multi', 'rapid', 'rapid', 'shock', 'shock', 'magnet']) s.applyCard(c);
  }
  const acc: Record<string, number> = {};
  const proto = Sim.prototype as any;
  const orig: Record<string, Function> = {};
  if (phased) {
    for (const p of PHASES) {
      orig[p] = proto[p];
      acc[p] = 0;
      proto[p] = function (this: Sim, ...args: unknown[]) {
        const t = performance.now();
        const r = orig[p].apply(this, args);
        acc[p] += performance.now() - t;
        return r;
      };
    }
  }
  const per: number[] = [];
  try {
    for (let k = 0; k < warm + steps; k++) {
      const a = k / 60;
      const inp = scenario === 'circle' ? { mx: Math.cos(a), my: Math.sin(a), dash: false } : { mx: 0, my: 0, dash: false };
      if (k === warm) for (const p of PHASES) acc[p] = 0;
      const t = performance.now();
      s.step(inp);
      const dt = performance.now() - t;
      if (k >= warm) per.push(dt);
    }
  } finally {
    if (phased) for (const p of PHASES) proto[p] = orig[p];
  }
  const mean = per.reduce((x, y) => x + y, 0) / per.length;
  return { n, scenario, mean, p50: quant(per, 0.5), p95: quant(per, 0.95), max: Math.max(...per), alive: s.enemyCount, phases: phased ? Object.fromEntries(PHASES.map((p) => [p, acc[p] / steps])) : null };
}

const a = parseArgs(process.argv.slice(2));
const counts = (a.counts ?? '500,1000,1500,2400').split(',').map(Number);
const steps = +(a.steps ?? 1200), warm = +(a.warm ?? 300);

console.log(`node ${process.version}, ${steps} measured steps after ${warm} warm-up steps\n`);
console.log('| enemies | scenario | mean ms/step | p50 | p95 | max | budget 4 ms (1,500) |');
console.log('|---|---|---|---|---|---|---|');
const phaseRows: string[] = [];
for (const n of counts) {
  for (const sc of ['still', 'circle', 'loaded'] as const) {
    const r = bench(n, steps, warm, sc, false);
    console.log(`| ${n} | ${sc} | ${r.mean.toFixed(3)} | ${r.p50.toFixed(3)} | ${r.p95.toFixed(3)} | ${r.max.toFixed(2)} | ${r.mean <= 4 ? 'ok' : 'OVER'} |`);
  }
  const ph = bench(n, steps, warm, 'loaded', true);
  const tot = Object.values(ph.phases!).reduce((x, y) => x + y, 0);
  phaseRows.push(`| ${n} | ${PHASES.map((p) => `${ph.phases![p].toFixed(3)} (${((ph.phases![p] / tot) * 100).toFixed(0)}%)`).join(' | ')} |`);
}
console.log('\nPer-phase mean ms/step (scenario "loaded", instrumented — wrapper overhead included):\n');
console.log(`| enemies | ${PHASES.join(' | ')} |`);
console.log(`|---|${PHASES.map(() => '---').join('|')}|`);
for (const r of phaseRows) console.log(r);
