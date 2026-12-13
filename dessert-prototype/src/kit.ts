// Shared "candy shop" UI kit for the canvas: chunky outlined panels, lipped candy buttons, outlined text.
import Phaser from 'phaser';

export const OUTLINE = 0x5a2e3a;
export const OUTLINE_CSS = '#5a2e3a';
export const FONT = 'Jua, "Pretendard Variable", sans-serif';

export interface CandyStyle {
  fill: number;
  lip: number;
  outline?: number;
  hi?: number; // highlight alpha
  stroke?: number;
  lipH?: number;
}

/** Rounded panel with a dark outline, a darker "lip" underneath and a glossy top band. */
export function candy(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, r: number, s: CandyStyle) {
  const o = s.stroke ?? 6;
  const lip = s.lipH ?? 12;
  g.fillStyle(s.outline ?? OUTLINE, 1);
  g.fillRoundedRect(x - o, y - o, w + o * 2, h + lip + o * 2, r + o);
  g.fillStyle(s.lip, 1);
  g.fillRoundedRect(x, y, w, h + lip, r);
  g.fillStyle(s.fill, 1);
  g.fillRoundedRect(x, y, w, h, r);
  if (s.hi !== 0) {
    g.fillStyle(0xffffff, s.hi ?? 0.32);
    g.fillRoundedRect(x + Math.min(24, w * 0.08), y + 8, w - Math.min(48, w * 0.16), Math.min(h * 0.32, 40), Math.min(r, 20));
  }
}

export function candyCircle(g: Phaser.GameObjects.Graphics, x: number, y: number, rad: number, s: CandyStyle) {
  const o = s.stroke ?? 6;
  const lip = s.lipH ?? 8;
  g.fillStyle(s.outline ?? OUTLINE, 1);
  g.fillCircle(x, y + lip / 2, rad + o + lip / 2);
  g.fillStyle(s.lip, 1);
  g.fillCircle(x, y + lip, rad);
  g.fillStyle(s.fill, 1);
  g.fillCircle(x, y, rad);
  g.fillStyle(0xffffff, s.hi ?? 0.35);
  g.fillEllipse(x, y - rad * 0.5, rad * 1.2, rad * 0.5);
}

/** White text with a thick dark outline and a soft drop shadow: the genre's standard label. */
export function label(scene: Phaser.Scene, x: number, y: number, text: string, size: number, color = '#ffffff', stroke = OUTLINE_CSS, thick?: number) {
  const t = scene.add.text(x, y, text, {
    fontFamily: FONT,
    fontSize: `${size}px`,
    color,
    stroke,
    strokeThickness: thick ?? Math.max(6, Math.round(size * 0.2)),
  });
  t.setShadow(0, Math.round(size * 0.08), 'rgba(90,46,58,0.45)', 0, true, false);
  return t;
}

/** Scale an image so its height (or width) matches a target size in logical px. */
export function fitH(img: Phaser.GameObjects.Image, h: number) {
  img.setScale(h / img.height);
  return img;
}
