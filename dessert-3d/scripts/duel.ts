// Headless duel check: does the better player win, and does every match end?
// npx tsx scripts/duel.ts [seeds] [profile A] [profile B]   profiles: newbie, casual, mid, fast, pro
//   pro keeps pairs back and merges them in one burst, uses toppings to build a set
import { Battle } from '../src/battle';
import { GRADES, VS, type Fam } from '../src/data';
import { botThink } from '../src/bot';
if (process.env.VS) Object.assign(VS, JSON.parse(process.env.VS));
const seeds = +(process.argv[2] ?? 60);
const THINK: Record<string, number> = { newbie: 3.2, casual: 1.6, mid: 1, fast: 0.6, pro: 0.6 };
/** Plays like a practised person: balanced upgrades, one main family, toppings and bursts used on purpose. */
function pro(b: Battle) {
  if (b.offer) {
    const val = (id: string) => ({ golddough: 9, echo: 6, fortune: 7, fountain: 9, butter: 6, espresso: 6, candy: 5, regular: 6, sparkle: 5, showcase: 4, piggy: 5 } as Record<string, number>)[id] ?? 3;
    let k = 0;
    b.offer.forEach((id, i) => val(id) > val(b.offer![k]) && (k = i));
    return void b.pick(k);
  }
  if (b.partyReady && (b.pressure > 14 || b.enemies.some((e) => e.boss) || b.incoming.length > 8)) b.party();
  const fav = b.setN.indexOf(Math.max(...b.setN)) as Fam;
  const burst = b.freeSlots <= 3 || b.chain > 0 && (b as any).chainT > 0 || b.pressure > 12 || b.incoming.length > 3 || b.wave < 4;
  if (burst) for (let g = 0; g < GRADES.length - 1; g++) for (let a = 0; a < b.units.length; a++) if (b.units[a]?.grade === g && b.partner(a) >= 0) {
    if (b.armed < 0 && g >= 1) {
      // steer the result towards a fairy it can merge with again
      const want = b.toppings.map((n, f) => (n ? b.units.filter((u) => u && u.fam === f && u.grade === g + 1).length * 2 + (f === fav ? 1 : 0) + 0.1 : -1));
      const f = want.indexOf(Math.max(...want));
      if (want[f] > 0.5) b.arm(f as Fam);
    }
    return void b.merge(a, b.partner(a));
  }
  const atk = b.upgradeCost('atk'), odds = b.upgradeCost('odds');
  if (b.wave >= 2 && atk <= b.cost * 1.1 && b.upgrade('atk')) return;
  if (b.wave >= 4 && odds <= b.cost * 2.2 && b.freeSlots < 8) { if (b.upgrade('odds')) return; if (b.freeSlots < 4) return; }
  if (b.freeSlots) return void b.summon();
  if (b.upgrade(`skill${fav}` as 'skill0') || b.upgrade('atk')) return;
  let w = -1;
  b.units.forEach((u, i) => u && b.partner(i) < 0 && u.grade < 2 && u.fam !== fav && (w < 0 || u.grade < b.units[w]!.grade) && (w = i));
  if (w >= 0) b.sell(w);
}
function duel(seed: number, pa: string, pb: string) {
  const s = [pa, pb].map((p, i) => ({ p, b: new Battle({ seed: seed * 7919 + i * 7777, versus: true }), think: 0, seen: [] as number[] }));
  let lead = 0, swaps = 0, crisis = [0, 0], prev = [false, false];
  while (!s[0].b.over && !s[1].b.over && s[0].b.time < 3000) {
    s.forEach((x, i) => {
      x.b.step(1 / 60);
      x.think -= 1 / 60;
      if (x.think <= 0) { x.think = THINK[x.p] * (x.p === 'pro' && x.b.chain > 0 && (x.b as any).chainT > 0 ? 0.5 : 1); x.p === 'pro' ? pro(x.b) : botThink(x.b, x.p !== 'casual' && x.p !== 'newbie'); }
      x.b.drain();
      if (x.b.crisis && !prev[i]) crisis[i]++;
      prev[i] = x.b.crisis;
    });
    s.forEach((x, i) => { const d = x.b.atk.map((n, k) => n - (x.seen[k] ?? 0)); if (d.some((n) => n > 0)) { s[1 - i].b.receive(d); x.seen = [...x.b.atk]; } });
    const d = s[0].b.pressure - s[1].b.pressure;
    if (Math.abs(d) >= 8 && Math.sign(d) !== lead) { lead = Math.sign(d); swaps++; }
  }
  return { win: s[0].b.over && s[1].b.over ? 0.5 : s[1].b.over ? 1 : 0, wave: Math.max(s[0].b.wave, s[1].b.wave), time: s[0].b.time / 1.5 / 60, swaps, crisis: crisis[0] + crisis[1], gap: Math.abs(s[0].b.sent - s[1].b.sent) / Math.max(1, s[0].b.sent, s[1].b.sent), sent: s[0].b.sent + s[1].b.sent, blocked: s[0].b.blocked + s[1].b.blocked };
}
if (process.argv[3] === 'solo') {
  for (const p of ['newbie', 'casual', 'mid', 'pro']) {
    const w = Array.from({ length: seeds }, (_, i) => {
      const b = new Battle({ seed: (i + 1) * 7919, versus: true });
      let think = 0;
      while (!b.over && b.time < 1500) { b.step(1 / 60); if ((think -= 1 / 60) <= 0) { think = THINK[p]; p === 'pro' ? pro(b) : botThink(b, p !== 'casual'); } b.drain(); }
      return [b.wave, b.sent];
    }).sort((x, y) => x[0] - y[0]);
    console.log(p, 'alone: wave', w.filter((_, i) => i % Math.ceil(seeds / 8) === 0).map((x) => x[0]).join(' '), 'sent/wave', (w.reduce((t, x) => t + x[1] / x[0], 0) / seeds).toFixed(1));
  }
  process.exit();
}
const pairs = process.argv[3] ? [[process.argv[3], process.argv[4]]] : [['mid', 'mid'], ['fast', 'fast'], ['fast', 'mid'], ['mid', 'casual'], ['pro', 'newbie'], ['pro', 'pro'], ['pro', 'fast']];
for (const [a, b] of pairs) {
  const r = Array.from({ length: seeds }, (_, i) => duel(i + 1, a, b)), avg = (f: (x: (typeof r)[0]) => number) => r.reduce((t, x) => t + f(x), 0) / seeds;
  const w = r.map((x) => x.wave).sort((x, y) => x - y), q = (p: number) => w[Math.floor(p * (seeds - 1))];
  console.log(`${a} vs ${b}: ${a} wins ${Math.round(avg((x) => x.win) * 100)}% | wave ${q(0)}/${q(0.25)}/${q(0.5)}/${q(0.75)}/${q(1)} | ${avg((x) => x.time).toFixed(1)} min | lead changes ${avg((x) => x.swaps).toFixed(1)} | crises ${avg((x) => x.crisis).toFixed(1)} | attack gap ${Math.round(avg((x) => x.gap) * 100)}% | sent ${avg((x) => x.sent).toFixed(0)} blocked ${avg((x) => x.blocked).toFixed(0)}`);
}
