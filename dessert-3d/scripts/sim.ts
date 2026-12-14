// Headless balance check: a bot plays many seeds.
// npx tsx scripts/sim.ts [seeds] [policy: greedy|lazy|noup]
//   greedy: fast reactions, buys sugar upgrades   lazy: slower human-ish cadence   noup: never upgrades
import { Battle } from '../src/battle';
import { TUNE } from '../src/data';
import { botThink } from '../src/bot';
if (process.env.TUNE) Object.assign(TUNE, JSON.parse(process.env.TUNE));
const seeds = +(process.argv[2] ?? 40);
const policy = process.argv[3] ?? 'greedy';

if (process.argv[1]?.endsWith('sim.ts')) {
  const rows: { wave: number; won: boolean }[] = [];
  for (let s = 1; s <= seeds; s++) {
    const b = new Battle({ seed: s * 7919, atkMul: 1, bonusSugar: 0 });
    let think = 0;
    while (!b.over && b.time < 2000) {
      b.step(1 / 60);
      think -= 1 / 60;
      if (think > 0) continue;
      think = policy === 'lazy' ? 1.2 : 0.4;
      botThink(b, policy !== 'noup');
      b.drain();
    }
    rows.push({ wave: b.wave, won: b.won });
  }
  const sorted = rows.map((r) => r.wave).sort((x, y) => x - y);
  const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))];
  console.log(`policy=${policy} win ${rows.filter((r) => r.won).length}/${seeds} | wave p25 ${q(0.25)} med ${q(0.5)} p75 ${q(0.75)}`);
}
