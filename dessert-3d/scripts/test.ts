// Rules check: npx tsx scripts/test.ts
import assert from 'node:assert/strict';
import { Battle } from '../src/battle';
import { botThink } from '../src/bot';
import { CARDS, CARD_ODDS, CARD_TIME, ENEMIES, ODDS_TABLE, PARTY_NEED, SELL_SUGAR, SLOTS, WAVES, WAVE_TIME, isCardWave, waveBoss, waveKinds, type Fam } from '../src/data';

const STEP = 1 / 60;
const run = (b: Battle, secs: number) => { for (let i = 0; i < secs * 60 && !b.over; i++) b.step(STEP); };
const put = (b: Battle, slot: number, fam: Fam, grade: number) => (b as any).place(slot, fam, grade, 0);
const tests: Record<string, () => void> = {
  'published odds add up to 100%'() {
    for (const row of [...ODDS_TABLE, CARD_ODDS]) assert.ok(Math.abs(row.reduce((a, x) => a + x, 0) - 1) < 1e-9);
  },
  'measured summon odds match the published table'() {
    for (const lv of [0, ODDS_TABLE.length - 1]) {
      const b = new Battle({ seed: 5 });
      b.oddsLv = lv;
      const n = 200000, seen = ODDS_TABLE[lv].map(() => 0);
      for (let i = 0; i < n; i++) seen[(b as any).rollGrade()]++;
      seen.forEach((c, g) => assert.ok(Math.abs(c / n - ODDS_TABLE[lv][g]) < 0.004, `lv${lv} grade ${g}: ${c / n}`));
    }
  },
  'same seed gives the same game'() {
    const play = () => { const b = new Battle({ seed: 77 }); for (let i = 0; i < 120; i++) { run(b, 0.5); botThink(b); if (b.offer) b.pick(0); } return [b.wave, b.sugar, b.stats.kills, b.score]; };
    assert.deepEqual(play(), play());
  },
  'summon costs sugar and stops when full or broke'() {
    const b = new Battle({ seed: 1 }), before = b.sugar, c = b.cost;
    assert.ok(b.summon() >= 0);
    assert.equal(b.sugar, before - c);
    b.sugar = 0;
    assert.equal(b.summon(), -1);
    b.sugar = 1e6;
    while (b.summon() >= 0);
    assert.equal(b.units.filter(Boolean).length, SLOTS);
  },
  'merge needs a matching pair and raises the grade'() {
    const b = new Battle({ seed: 1 });
    put(b, 0, 0, 1); put(b, 1, 0, 1); put(b, 2, 1, 1); put(b, 3, 0, 4); put(b, 4, 0, 4);
    assert.equal(b.merge(0, 2), false);
    assert.equal(b.merge(3, 4), false, 'mythic is the top grade');
    b.toppings[3] = 1; b.arm(3);
    assert.equal(b.merge(0, 1), true);
    assert.deepEqual([b.units[0], b.units[1]!.grade, b.units[1]!.fam, b.toppings[3]], [null, 2, 3, 0]);
  },
  'sell refunds by grade'() {
    const b = new Battle({ seed: 1 });
    put(b, 0, 2, 3);
    const s = b.sugar;
    assert.ok(b.sell(0));
    assert.equal(b.sugar, s + SELL_SUGAR[3]);
    assert.equal(b.sell(0), false);
  },
  'set bonus turns on at 3 and 6, and off again'() {
    const b = new Battle({ seed: 1 });
    for (let i = 0; i < 6; i++) b.summon.call(Object.assign(b, { sugar: 999 }), { fam: 0, slot: i });
    assert.equal(b.setLv[0], 2);
    b.sell(0);
    assert.equal(b.setLv[0], 1);
    for (const i of [1, 2, 3]) b.sell(i);
    assert.equal(b.setLv[0], 0);
  },
  'party needs a full gauge and ends'() {
    const b = new Battle({ seed: 1 });
    assert.equal(b.party(), false);
    b.partyPts = PARTY_NEED;
    assert.ok(b.party());
    run(b, 7);
    assert.ok(b.partyT <= 0);
  },
  'every card can be taken and changes something'() {
    for (const c of CARDS) {
      const b = new Battle({ seed: 3 }), snap = JSON.stringify([b.mods, b.sugar, b.toppings]);
      b.offer = [c.id, c.id, c.id];
      assert.ok(b.pick(1), c.id);
      assert.notEqual(JSON.stringify([b.mods, b.sugar, b.toppings]), snap, c.id);
      assert.equal(b.offer, null);
    }
  },
  'cards never exceed their limit'() {
    const b = new Battle({ seed: 8 });
    for (let i = 0; i < 80; i++) { b.offer = (b as any).rollCards(); b.sugar = 99; b.reroll(); b.rerolled = false; assert.equal(new Set(b.offer).size, 3); b.pick(i % 3); }
    for (const c of CARDS) if (Number.isFinite(c.max)) assert.ok((b.cards[c.id] ?? 0) <= c.max, `${c.id} ${b.cards[c.id]}`);
  },
  'versus picks a card by itself, solo waits'() {
    const w = Array.from({ length: 10 }, (_, i) => i + 1).find(isCardWave)!;
    for (const versus of [true, false]) {
      const b = new Battle({ seed: 2, versus });
      b.wave = w - 1; b.waveT = WAVE_TIME - 0.01; run(b, 0.1);
      assert.equal(b.offer?.length, 3);
      run(b, CARD_TIME + 0.5);
      assert.equal(!!b.offer, !versus);
    }
  },
  'overflow ends the run'() {
    const b = new Battle({ seed: 2 });
    for (let i = 0; i < 60; i++) (b as any).spawn('ant', i * 20);
    run(b, 2);
    assert.ok(b.over && !b.won);
  },
  'clearing the last wave wins, and endless goes on'() {
    const b = new Battle({ seed: 2 });
    b.wave = WAVES; (b as any).queue = []; b.enemies = []; b.waveT = WAVE_TIME - 0.01;
    run(b, 1.5);
    assert.ok(b.won && b.over);
    b.continueEndless();
    assert.ok(!b.over && b.endless);
    run(b, 1);
    assert.equal(b.wave, WAVES + 1);
    for (let i = 0; i < 90; i++) (b as any).spawn('ant', i * 20);
    b.drain(); run(b, 2);
    assert.ok(b.over && b.won);
    assert.ok(b.drain().some((e) => e.t === 'end' && !e.won));
  },
  'versus: kills are sent and received ants show up'() {
    const b = new Battle({ seed: 4, versus: true });
    b.sugar = 5000;
    for (let i = 0; i < 40; i++) { run(b, 1); botThink(b); }
    assert.ok(b.sent > 0 && b.outgoing === b.sent);
    const q = new Battle({ seed: 4, versus: true });
    q.receive(5);
    assert.equal(q.received, 5);
    run(q, 6);
    assert.ok(q.pressure > new Battle({ seed: 4, versus: true }).pressure);
  },
  'every wave has known enemies; every boss acts without breaking'() {
    for (let n = 1; n <= 60; n++) for (const k of [...waveKinds(n), ...(waveBoss(n) ? [waveBoss(n)!] : [])]) assert.ok(ENEMIES[k], `wave ${n} ${k}`);
    for (const k of Object.keys(ENEMIES) as (keyof typeof ENEMIES)[]) {
      const b = new Battle({ seed: 6 });
      b.mods.limit = 500;
      for (let i = 0; i < 20; i++) put(b, i, (i % 4) as Fam, 3);
      b.skillLv = [5, 5, 5, 5];
      (b as any).spawn(k, 0);
      for (let i = 0; i < 60 * 25; i++) { b.step(STEP); if (b.offer) b.pick(0); for (const e of b.enemies) assert.ok(Number.isFinite(e.hp) && Number.isFinite(e.d), k); }
      for (const e of b.drain()) for (const v of Object.values(e)) assert.ok(typeof v !== 'number' || Number.isFinite(v), `${k} ${JSON.stringify(e)}`);
    }
  },
};
let bad = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e as Error).message.split('\n').slice(0, 3).join(' ')); }
}
console.log(`${Object.keys(tests).length - bad}/${Object.keys(tests).length} passed`);
process.exit(bad ? 1 : 0);
