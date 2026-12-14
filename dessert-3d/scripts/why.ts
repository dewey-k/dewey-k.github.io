import { Battle } from '../src/battle';
import { GRADES, ODDS_TABLE, TUNE } from '../src/data';
if (process.env.TUNE) Object.assign(TUNE, JSON.parse(process.env.TUNE));
const lv = +(process.argv[2] ?? 5), atk = +(process.argv[3] ?? 15);
for (let s = 1; s <= 8; s++) {
  const b = new Battle({ seed: s * 7919, atkMul: 1 + 0.2 * atk, bonusSugar: 0, odds: ODDS_TABLE[lv], skillLv: [lv, lv, lv, lv] });
  let think = 0; const log: string[] = [];
  while (!b.over && b.time < 900) {
    b.step(1 / 60); think -= 1 / 60;
    if (Math.abs(b.time % 20) < 1 / 60) log.push(`w${b.wave}:p${b.pressure}/pw${b.power}`);
    if (think > 0) continue; think = 0.4;
    let done = false;
    for (let g = 0; g < GRADES.length - 1 && !done; g++)
      for (let a = 0; a < 20 && !done; a++) for (let c = a + 1; c < 20 && !done; c++)
        if (b.units[a]?.grade === g && b.canMerge(a, c)) { b.merge(a, c); done = true; }
    if (!done) b.summon();
    b.drain();
  }
  const boss = b.enemies.find(e => e.boss);
  console.log(s, b.won ? 'WIN' : 'LOSE', 'wave', b.wave, 't', b.time.toFixed(0), 'pressure', b.pressure, 'boss', boss ? `${Math.round(boss.hp)}/${Math.round(boss.maxHp)}` : '-', log.slice(-5).join(' '));
}
if (process.env.DUMP) {
  const s = +process.env.DUMP;
  const b = new Battle({ seed: s * 7919, atkMul: 1 + 0.2 * atk, bonusSugar: 0, odds: ODDS_TABLE[lv], skillLv: [lv, lv, lv, lv] });
  let think = 0;
  while (!b.over && b.time < 900) {
    b.step(1 / 60); think -= 1 / 60;
    if (think > 0) continue; think = 0.4;
    let done = false;
    for (let g = 0; g < GRADES.length - 1 && !done; g++)
      for (let a = 0; a < 20 && !done; a++) for (let c = a + 1; c < 20 && !done; c++)
        if (b.units[a]?.grade === g && b.canMerge(a, c)) { b.merge(a, c); done = true; }
    if (!done) b.summon();
    b.drain();
  }
  console.log('units', b.units.map(u => u ? `${u.fam}${u.grade}` : '..').join(' '));
  console.log('enemies', b.enemies.slice(0, 12).map(e => `${e.boss ? 'B' : 'e'}(${Math.round(e.x)},${Math.round(e.y)} hp${Math.round(e.hp)} inc${Math.round(e.incoming)} st${e.stunT.toFixed(1)})`).join(' '));
  console.log('shots', b.shots.length, 'sugar', b.sugar);
}
