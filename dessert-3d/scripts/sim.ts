// Headless balance check: a simple bot plays many seeds.
// npx tsx scripts/sim.ts [seeds] [profile: none|light|mid|max] [policy: greedy|topping|lazy]
import { Battle } from '../src/battle';
import { GRADES, ODDS_TABLE, TUNE } from '../src/data';
if (process.env.TUNE) Object.assign(TUNE, JSON.parse(process.env.TUNE));
const seeds = +(process.argv[2] ?? 40);
const profile = process.argv[3] ?? 'none';
const policy = process.argv[4] ?? 'greedy';
const P: Record<string, { atk: number; odds: number; sk: number }> = {
  none: { atk: 0, odds: 0, sk: 0 }, light: { atk: 4, odds: 1, sk: 1 }, mid: { atk: 8, odds: 2, sk: 2 }, max: { atk: 15, odds: 5, sk: 5 },
};
const pr = P[profile];
const atkMul = 1 + 0.2 * pr.atk;
const rows: { wave: number; won: boolean; t: number; leg: number; best: number; merges: number; summons: number; peak: number; myth: number }[] = [];
for (let s = 1; s <= seeds; s++) {
  const b = new Battle({ seed: s * 7919, atkMul, bonusSugar: 0, odds: ODDS_TABLE[pr.odds], skillLv: [pr.sk, pr.sk, pr.sk, pr.sk] });
  let think = 0;
  while (!b.over && b.time < 900) {
    b.step(1 / 60);
    think -= 1 / 60;
    if (think > 0) continue;
    think = policy === 'lazy' ? 1.5 : 0.4; // human-ish reaction cadence
    // merge lowest pair first
    let done = false;
    for (let g = 0; g < GRADES.length - 1 && !done; g++)
      for (let a = 0; a < b.units.length && !done; a++)
        for (let c = a + 1; c < b.units.length && !done; c++)
          if (b.units[a]?.grade === g && b.canMerge(a, c)) {
            if (policy === 'topping' && b.armed === -1) {
              // steer toward berry/choco (best single + aoe)
              const pref = [0, 3, 2, 1].find((f) => b.toppings[f] > 0);
              if (pref !== undefined && g >= 1) b.arm(pref as 0);
            }
            b.merge(a, c);
            done = true;
          }
    if (!done) b.summon();
    b.drain();
  }
  rows.push({ wave: b.wave, won: b.won, t: b.time, leg: b.stats.legendaries, best: b.stats.bestGrade, merges: b.stats.merges, summons: b.stats.summons, peak: b.peakPressure, myth: b.stats.gradeCounts[4] });
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(`policy=${policy} profile=${profile} seeds=${seeds}`);
console.log(`win ${rows.filter((r) => r.won).length}/${seeds} | wave med ${med(rows.map((r) => r.wave))} | time med ${med(rows.map((r) => r.t)).toFixed(0)}s | legend>=1: ${rows.filter((r) => r.leg > 0).length}/${seeds} | best grade med ${med(rows.map((r) => r.best))} | merges med ${med(rows.map((r) => r.merges))} summons med ${med(rows.map((r) => r.summons))} | peak med ${med(rows.map((r) => r.peak))} | mythic runs ${rows.filter((r) => r.myth > 0).length}`);
const hist: Record<number, number> = {};
rows.forEach((r) => (hist[r.wave] = (hist[r.wave] ?? 0) + 1));
console.log('wave reached:', JSON.stringify(hist));
