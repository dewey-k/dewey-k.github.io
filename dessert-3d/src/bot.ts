// Simple player bot: used by the headless balance sim and by the versus-mode AI opponent.
import type { Battle, UpgradeKind } from './battle';
import { GRADES, cardById } from './data';

export function botThink(b: Battle, upgrades = true) {
  if (b.offer) {
    let best = 0;
    b.offer.forEach((id, i) => cardById(id).tier > cardById(b.offer![best]).tier && (best = i));
    b.pick(best);
  }
  if (b.partyReady && (b.enemies.some((e) => e.boss) || b.pressure > b.limit * 0.35)) b.party();
  for (let g = 0; g < GRADES.length - 1; g++)
    for (let a = 0; a < b.units.length; a++)
      if (b.units[a]?.grade === g) {
        const c = b.partner(a);
        if (c >= 0) {
          b.merge(a, c);
          return;
        }
      }
  const full = b.freeSlots === 0;
  if (upgrades) {
    const fav = b.setN.indexOf(Math.max(...b.setN));
    const opts: UpgradeKind[] = ['atk', 'odds', `skill${fav}` as UpgradeKind];
    opts.sort((x, y) => b.upgradeCost(x) - b.upgradeCost(y));
    // upgrade when the board is full, or when an upgrade is cheaper than the next summon (after the opening)
    const worth = b.wave >= 3 && b.upgradeCost(opts[0]) <= b.cost * 1.3;
    if ((full || worth) && b.upgrade(opts[0])) return;
    if (!full && worth) return; // saving up
  }
  if (!full) return void b.summon();
  // board stuck with no pairs: send the weakest home
  let w = 0;
  b.units.forEach((u, i) => u!.grade < b.units[w]!.grade && (w = i));
  if (b.units[w]!.grade === 0 && b.sugar > b.cost * 2) b.sell(w);
}
