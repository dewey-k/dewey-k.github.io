// FULCRUM headless perf: ms per sim step in stress mode (sim.stressCount = N).
//
//   npx tsx scripts/perf.ts [--counts 500,1000,1500,2400] [--steps 1200] [--warm 300]
//
// Reports mean / p50 / p95 / max ms per step and a per-phase breakdown obtained
// by wrapping Sim's (TS-private) update methods at runtime. Nothing under src/ is edited.

import { Sim } from '../src/sim/sim';

const PHASES = ['updateTilt', 'spawn', 'updatePlayer', 'buildGrid', 'updateEnemies', 'updateOrbs', 'updateWeapon', 'updateBolts', 'updateExtraWeapons', 'updateGems'] as const;
const WEAPON_LEVELS = ['orbitLevel', 'wellLevel', 'weightLevel', 'sparkLevel', 'mineLevel', 'ramLevel', 'lanceLevel', 'shockLevel'] as const;
type Scenario = 'still' | 'circle' | 'loaded' | 'maxed';

function parseArgs(argv: string[]) {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1] ?? '1', i++;
  return a;
}

const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

function bench(n: number, steps: number, warm: number, scenario: Scenario, phased: boolean, without?: string) {
  const s = new Sim(42);
  s.stressCount = n;
  if (scenario === 'maxed') {
    // every card at max (all 8 weapons live) and the full enemy mix incl. spitters/chargers/clingers
    s.maxOutCards();
    if (without) (s as any)[without] = 0;
    const mix = [0, 0, 0, 1, 2, 4, 5, 6];
    const orig = s.spawnEnemy.bind(s);
    s.spawnEnemy = (kind: number, angle?: number) => orig(kind === 3 ? 3 : mix[s.rng.int(mix.length)], angle);
  }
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
      const inp = scenario === 'circle' || scenario === 'maxed' ? { mx: Math.cos(a), my: Math.sin(a), dash: scenario === 'maxed' && k % 60 === 0 } : { mx: 0, my: 0, dash: false };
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
const scenarios: Scenario[] = (a.scenarios ?? 'still,circle,loaded,maxed').split(',') as Scenario[];

console.log(`node ${process.version}, ${steps} measured steps after ${warm} warm-up steps\n`);
console.log('| enemies | scenario | mean ms/step | p50 | p95 | max | budget 4 ms (1,500) |');
console.log('|---|---|---|---|---|---|---|');
const phaseRows: string[] = [];
for (const n of counts) {
  for (const sc of scenarios) {
    const r = bench(n, steps, warm, sc, false);
    console.log(`| ${n} | ${sc} | ${r.mean.toFixed(3)} | ${r.p50.toFixed(3)} | ${r.p95.toFixed(3)} | ${r.max.toFixed(2)} | ${r.mean <= 4 ? 'ok' : 'OVER'} |`);
  }
  const ph = bench(n, steps, warm, scenarios.includes('maxed') ? 'maxed' : 'loaded', true);
  const tot = Object.values(ph.phases!).reduce((x, y) => x + y, 0);
  phaseRows.push(`| ${n} | ${PHASES.map((p) => `${ph.phases![p].toFixed(3)} (${((ph.phases![p] / tot) * 100).toFixed(0)}%)`).join(' | ')} |`);
}
console.log(`\nPer-phase mean ms/step (scenario "${scenarios.includes('maxed') ? 'maxed' : 'loaded'}", instrumented — wrapper overhead included):\n`);
console.log(`| enemies | ${PHASES.join(' | ')} |`);
console.log(`|---|${PHASES.map(() => '---').join('|')}|`);
for (const r of phaseRows) console.log(r);

if (a.weapons) {
  // marginal cost of each weapon: maxed scenario with that one weapon switched off
  const n = +a.weapons;
  const full = bench(n, steps, warm, 'maxed', false);
  console.log(`\nMarginal weapon cost at ${n} enemies (maxed, circle+dash): full ${full.mean.toFixed(3)} ms/step\n`);
  console.log('| weapon off | mean ms/step | saved |');
  console.log('|---|---|---|');
  for (const w of WEAPON_LEVELS) {
    const r = bench(n, steps, warm, 'maxed', false, w);
    console.log(`| ${w} | ${r.mean.toFixed(3)} | ${(full.mean - r.mean).toFixed(3)} |`);
  }
}
