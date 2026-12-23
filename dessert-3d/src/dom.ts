// Small DOM helpers shared by the HUD and the menus.
export const $ = (id: string) => document.getElementById(id)!;
export const fmt = (n: number) => Math.floor(n).toLocaleString('ko-KR');
export const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;
export const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
export const app = $('app');

/** Restart a CSS animation class. */
export function pulse(el: Element | null | undefined, cls: string) {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

let bannerT = 0;
export function banner(text: string, cls = '', sub = '') {
  const b = $('banner');
  b.className = '';
  void b.offsetWidth;
  b.textContent = text;
  if (sub) b.append(Object.assign(document.createElement('small'), { textContent: sub }));
  b.className = `show ${cls}`;
  bannerT = performance.now();
}
export function updateBanner() {
  if (bannerT && performance.now() - bannerT > 1500) {
    bannerT = 0;
    $('banner').className = '';
  }
}

/** Only touches the DOM when the value changed: the HUD refreshes every frame. */
const shown = new Map<string, string>();
export function setText(id: string, v: string) {
  if (shown.get(id) === v) return;
  shown.set(id, v);
  $(id).textContent = v;
}
export function setWidth(id: string, share: number) {
  const v = `${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%`;
  if (shown.get(id) === v) return;
  shown.set(id, v);
  $(id).style.width = v;
}

/** Original line icons for cards, missions and menus. */
const P: Record<string, string> = {
  atk: '<path d="M12 3l2.4 5.6 6 .6-4.6 4 1.4 6L12 16l-5.2 3.2 1.4-6-4.6-4 6-.6z"/>',
  spd: '<path d="M13 2L5 13h5l-1 9 9-12h-6z"/>',
  crit: '<path d="M12 2v6M12 16v6M2 12h6M16 12h6" /><circle cx="12" cy="12" r="4"/>',
  sugar: '<rect x="5" y="5" width="14" height="14" rx="3.5"/><path d="M9 9.5h3"/>',
  topping: '<path d="M12 9c-5 0-7 3-6 6.5S9.500 21 12 21s5-2 6-5.500S17 9 12 9zM12 9c0-3 2-5 5-6"/>',
  range: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3"/>',
  ice: '<path d="M12 2v20M3.500 7l17 10M20.500 7l-17 10"/>',
  party: '<path d="M4 20l5-12 7 7zM14 5c1-2 3-2 4-1M18 9c2-1 3 0 3 2M15 3v0M20 5v0"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.500 8-8 9.500C7.500 20 4 17 4 12V6z"/>',
  star: '<path d="M12 2l1.800 7.200L21 11l-7.200 1.800L12 20l-1.800-7.200L3 11l7.200-1.800z"/>',
};
export const icon = (id: string) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[id] ?? P.star}</svg>`;
