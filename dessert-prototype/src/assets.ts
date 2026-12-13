// Generated sprite art (cut-out PNGs in src/assets). Missing keys fall back to vector art in art.ts.
const SPRITES = import.meta.glob('./assets/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const spriteEntries = () =>
  Object.entries(SPRITES).map(([path, url]) => ({ key: path.slice('./assets/'.length, -4), url }));

export const spriteUrl = (key: string): string | undefined => SPRITES[`./assets/${key}.png`];
