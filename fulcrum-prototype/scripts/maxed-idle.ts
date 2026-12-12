// Regression check for playtest feedback: "with every card collected you can
// stand still in the middle and survive forever". Every card is maxed at the
// given start time, then the player never moves. They must die.
import { Sim, RUN_LENGTH } from '../src/sim/sim';

const seeds = Number(process.argv[2] ?? 20);
const startAt = Number(process.argv[3] ?? 0); // seconds before cards are maxed (horde scaling already applied)
const out: number[] = [];
let wins = 0;
for (let s = 1; s <= seeds; s++) {
  const sim = new Sim(1000 + s);
  sim.time = startAt;
  sim.maxOutCards();
  sim.hp = sim.maxHp;
  // a player holding every card is ~level 76; starting at 1 would hand out dozens of free MEND heals
  sim.level = 76;
  sim.xpNeed = Math.floor(8 + 76 * 5 + 76 ** 2);
  while (!sim.over) {
    if (sim.pendingChoices) sim.choose(0);
    sim.step({ mx: 0, my: 0, dash: false });
  }
  out.push(sim.time - startAt);
  if (sim.won) wins++;
}
out.sort((a, b) => a - b);
const med = out[Math.floor(out.length / 2)];
console.log(`maxed-idle from t=${startAt}s: survival median ${med.toFixed(1)}s, p25 ${out[Math.floor(out.length * 0.25)].toFixed(1)}, p75 ${out[Math.floor(out.length * 0.75)].toFixed(1)}, max ${out[out.length - 1].toFixed(1)}, wins ${wins}/${seeds}`);
const limit = 240;
console.log(med < limit && wins === 0 ? `[PASS] standing still with every card dies (median < ${limit}s, no wins)` : `[FAIL] idle with every card survives too long (run length ${RUN_LENGTH}s)`);
