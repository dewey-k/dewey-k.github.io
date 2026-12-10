import { Sim } from '../src/sim/sim';
for (const pol of ['idle','kite']) {
  const s = new Sim(42);
  let steps = 0; const t0 = Date.now();
  while (!s.over && steps < 60*600) {
    if (s.pendingChoices) s.choose(0);
    let mx=0,my=0;
    if (pol==='kite') { // move toward center, away from nearest-ish
      mx = -s.px/200 - s.tiltX; my = -s.py/200 - s.tiltY;
    }
    s.step({mx,my,dash:false}); steps++;
  }
  console.log(pol, 't=',s.time.toFixed(1),'cause=',s.cause,'won=',s.won,'lvl=',s.level,'alive=',s.enemyCount,JSON.stringify(s.stats),'tilt=',s.tiltMag.toFixed(2),'ms=',Date.now()-t0);
}
