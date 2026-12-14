// Simple player bot: used by the headless balance sim and by the versus-mode AI opponent.
import type { Battle, UpgradeKind } from './battle';
import { GRADES } from './data';

export function botThink(b: Battle, upgrades = true) {
  let done = false;
  for (let g = 0; g < GRADES.length - 1 && !done; g++)
    for (let a = 0; a < b.units.length && !done; a++)
      for (let c = a + 1; c < b.units.length && !done; c++)
        if (b.units[a]?.grade === g && b.canMerge(a, c)) {
          b.merge(a, c);
          done = true;
        }
  if (done) return;
  const full = b.freeSlots === 0;
  if (upgrades) {
    const counts = [0, 0, 0, 0];
    b.units.forEach((u) => u && (counts[u.fam] += 1 + u.grade));
    const fav = counts.indexOf(Math.max(...counts));
    const opts: UpgradeKind[] = ['atk', 'odds', `skill${fav}` as UpgradeKind];
    opts.sort((x, y) => b.upgradeCost(x) - b.upgradeCost(y));
    // upgrade when the board is full, or when an upgrade is cheaper than the next summon (after the opening)
    if ((full || (b.wave >= 3 && b.upgradeCost(opts[0]) <= b.cost * 1.3)) && b.upgrade(opts[0])) return;
    if (!full && b.wave >= 3 && b.upgradeCost(opts[0]) <= b.cost * 1.3) return; // saving up
  }
  if (!full) b.summon();
}

