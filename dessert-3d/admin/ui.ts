// Page building for the admin screen. html`` escapes every value, so names and messages typed by other people stay text.
export class Raw { constructor(readonly s: string) {} toString() { return this.s; } }
const one = (v: unknown): string => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(one).join('') : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
export const html = (s: TemplateStringsArray, ...v: unknown[]) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? one(v[i]) : ''), ''));
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, from: ParentNode = document) => from.querySelector<T>(sel)!;
export const put = (el: Element, r: Raw) => (el.innerHTML = r.s);
export const num = (n: unknown) => Number(n ?? 0).toLocaleString('ko-KR');
const pad = (n: number) => String(n).padStart(2, '0');
export const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}.${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const ago = (iso: string) => {
  const m = (Date.now() - new Date(iso).getTime()) / 6e4;
  return m < 2 ? '방금' : m < 60 ? `${Math.floor(m)}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};
export const codeOf = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

let t = 0;
export function toast(text: string, bad = false) {
  const el = $('#toast');
  el.textContent = text;
  el.className = bad ? 'bad' : '';
  el.hidden = false;
  clearTimeout(t);
  t = window.setTimeout(() => (el.hidden = true), bad ? 5000 : 3000);
}
/** Every action that reaches users is confirmed with what will happen, in words. */
export function ask(title: string, body: Raw, yes: string, danger = false) {
  const d = $<HTMLDialogElement>('#ask');
  put(d, html`<form method="dialog"><h2>${title}</h2><div class="ask-b">${body}</div><menu><button value="">취소</button><button value="y" class="${danger ? 'danger' : 'main'}">${yes}</button></menu></form>`);
  d.returnValue = '';
  d.showModal();
  return new Promise<boolean>((ok) => d.addEventListener('close', () => ok(d.returnValue === 'y'), { once: true }));
}

/** Fourteen daily columns of one measure, with hover values and a table for reading exact numbers. */
export function bars(title: string, note: string, rows: { day: string; n: number }[], tone: 'dessert' | 'simsim') {
  const W = 420, H = 150, L = 34, B = 20, max = Math.max(1, ...rows.map((r) => r.n));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5, 1e6].find((s) => max / s <= 3) ?? 1e7, top = Math.ceil(max / step) * step;
  const slot = (W - L) / rows.length, w = Math.min(18, slot - 6), y = (v: number) => 8 + (H - B - 8) * (1 - v / top);
  const d = (s: string) => `${+s.slice(5, 7)}.${+s.slice(8)}`;
  const last = rows[rows.length - 1];
  return html`<figure class="chart ${tone}"><figcaption><b>${title}</b><span>${note}</span></figcaption>
    <div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}, 최근 14일. 오늘 ${num(last?.n)}">
      ${Array.from({ length: Math.round(top / step) + 1 }, (_, i) => html`<line x1="${L}" x2="${W}" y1="${y(i * step)}" y2="${y(i * step)}" class="${i ? 'grid' : 'base'}"/><text x="${L - 6}" y="${y(i * step) + 4}" text-anchor="end">${num(i * step)}</text>`)}
      ${rows.map((r, i) => {
        const x = L + slot * i + (slot - w) / 2, h = y(0) - y(r.n), k = Math.min(4, h);
        return html`<g data-tip="${d(r.day)}  ${num(r.n)}" tabindex="0"><rect x="${L + slot * i}" y="0" width="${slot}" height="${H - B}" fill="transparent"/>${h > 0 ? html`<path d="M${x} ${y(0)}v${-(h - k)}q0 ${-k} ${k} ${-k}h${w - 2 * k}q${k} 0 ${k} ${k}v${h - k}z"/>` : ''}</g>
          ${i % 3 === 1 || i === rows.length - 1 ? html`<text x="${x + w / 2}" y="${H - 4}" text-anchor="middle">${i === rows.length - 1 ? '오늘' : d(r.day)}</text>` : ''}`;
      })}</svg><span class="tip" hidden></span></div>
    <details><summary>숫자로 보기</summary><table><tbody>${[...rows].reverse().map((r) => html`<tr><td>${d(r.day)}</td><td class="n">${num(r.n)}</td></tr>`)}</tbody></table></details></figure>`;
}
/** One listener serves every chart on the page. */
export function wireTips(root: HTMLElement) {
  const show = (ev: Event) => {
    const g = (ev.target as Element).closest<SVGGElement>('[data-tip]'), plot = (ev.target as Element).closest<HTMLElement>('.plot');
    root.querySelectorAll<HTMLElement>('.tip').forEach((x) => (x.hidden = true));
    if (!g || !plot) return;
    const tip = $('.tip', plot), a = plot.getBoundingClientRect(), b = (g.querySelector('path') ?? g).getBoundingClientRect();
    tip.textContent = g.dataset.tip!;
    tip.hidden = false;
    tip.style.left = `${Math.max(34, Math.min(a.width - 34, b.left - a.left + b.width / 2))}px`;
    tip.style.top = `${b.top - a.top}px`;
  };
  for (const e of ['pointerover', 'focusin', 'pointerleave']) root.addEventListener(e, show);
}
