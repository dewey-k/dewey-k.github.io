// Headless balance check: a bot plays many seeds.
// npx tsx scripts/sim.ts [seeds] [policy: greedy|lazy|noup] [difficulty 0-2]
//   greedy: fast reactions, buys sugar upgrades   lazy: slower human-ish cadence   noup: never upgrades
// TUNE='{"hpGrow":1.2}' overrides balance knobs.
import { Battle } from '../src/battle';
import { DIFFS, TUNE } from '../src/data';
import { botThink } from '../src/bot';
if (process.env.TUNE) Object.assign(TUNE, JSON.parse(process.env.TUNE));
const seeds = +(process.argv[2] ?? 40);
const policy = process.argv[3] ?? 'greedy';
const diff = +(process.argv[4] ?? 0);

const waves: number[] = [];
const deaths: Record<number, number> = {};
let wins = 0;
const dmg = [0, 0, 0, 0], grades = [0, 0, 0, 0, 0];
for (let s = 1; s <= seeds; s++) {
  const b = new Battle({ seed: s * 7919, hpMul: DIFFS[diff].hp });
  let think = 0;
  while (!b.over && b.time < 2000) {
    b.step(1 / 60);
    think -= 1 / 60;
    if (think > 0) continue;
    think = policy === 'lazy' ? 1.2 : 0.4;
    botThink(b, policy !== 'noup');
    b.drain();
  }
  waves.push(b.wave);
  if (b.won) wins++;
  else deaths[b.wave] = (deaths[b.wave] ?? 0) + 1;
  b.stats.dmg.forEach((d, i) => (dmg[i] += d / Math.max(1, b.stats.dmg.reduce((a, x) => a + x))));
  grades[b.stats.bestGrade]++;
}
waves.sort((x, y) => x - y);
const q = (p: number) => waves[Math.floor(p * (waves.length - 1))];
console.log(
  `${DIFFS[diff].id}/${policy} win ${wins}/${seeds} | wave p25 ${q(0.25)} med ${q(0.5)} p75 ${q(0.75)} | deaths ${JSON.stringify(deaths)} | dmg% ${dmg.map((d) => Math.round((d / seeds) * 100))} | best grade ${grades}`,
);
