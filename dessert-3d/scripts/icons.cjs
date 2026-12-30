// Redraws the app icons and the link preview from the real 3D characters. Run while `npm run preview` is up:  node scripts/icons.cjs http://localhost:4173/
const { chromium } = require('playwright');
(async () => {
  const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await br.newPage({ viewport: { width: 390, height: 694 } });
  await p.goto(process.argv[2] + '?q=high');
  await p.waitForFunction(() => window.__big);
  const pic = await p.evaluate(() => [[0, 0], [1, 1], [2, 1], [3, 3], [0, 1]].map(([f, g]) => window.__big(f, { skin: null, hat: null }, g)));
  const font = await p.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r instanceof CSSFontFaceRule).map((r) => r.cssText.replace(/url\("?([^")]+)"?\)/g, (_, u) => `url("${new URL(u, r.parentStyleSheet.href).href}")`)).join('\n'));
  const out = __dirname + '/../public/';
  const shoot = async (html, w, h, name) => {
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate((x) => (document.documentElement.innerHTML = x), `<style>${font} *{margin:0;box-sizing:border-box} body{width:${w}px;height:${h}px;overflow:hidden;font-family:Jua;position:relative;background:none}</style>${html}`);
    await p.evaluate(() => Promise.all([document.fonts.load('90px Jua', '말랑디저트수비대소환하고'), ...[...document.images].map((i) => i.decode())]));
    await p.screenshot({ path: out + name, omitBackground: true });
  };
  const icon = (s, r, k) => `<div style="position:absolute;inset:0;border-radius:${r}px;background:#ffd3dc;overflow:hidden"><i style="position:absolute;left:-10%;right:-10%;bottom:-38%;height:72%;border-radius:50%;background:#fffaf0"></i><img src="${pic[4]}" style="position:absolute;width:${k * 100}%;left:${(1 - k) * 50}%;top:${(1 - k) * 50 - 3}%"></div>`;
  await shoot(icon(512, 112, 1.22), 512, 512, 'icon-512.png');
  await shoot(icon(192, 42, 1.22), 192, 192, 'icon-192.png');
  await shoot(icon(180, 0, 1.18), 180, 180, 'icon-180.png');
  await shoot(icon(512, 0, 0.98), 512, 512, 'icon-mask.png');
  const check = 'background:conic-gradient(#ffd3dc 25%,#ffe3e8 0 50%,#ffd3dc 0 75%,#ffeef1 0) 0 0/120px 120px';
  await shoot(`<div style="position:absolute;inset:0;background:#cfeaf8"></div><i style="position:absolute;left:-200px;right:-200px;top:250px;height:900px;border-radius:50%;background:#cfe8b4"></i><div style="position:absolute;left:0;right:0;bottom:0;height:190px;${check};border-top:8px solid #6b4a3c"></div>
    <p style="position:absolute;left:0;right:0;top:38px;text-align:center;font-size:132px;line-height:1;color:#ffa3b3;-webkit-text-stroke:26px #6b4a3c;paint-order:stroke fill">말랑 디저트 수비대</p>
    <p style="position:absolute;left:0;right:0;top:196px;text-align:center;font-size:42px;color:#6b4a3c">소환하고 합성해서 진열장을 지켜요</p>
    ${[[1, 60], [0, 330], [2, 600], [3, 850]].map(([f, x]) => `<img src="${pic[f ? f : 4]}" style="position:absolute;width:340px;left:${x - 20}px;top:${f === 3 ? 246 : 262}px">`).join('')}`, 1200, 630, 'og.png');
  await br.close();
})().catch((e) => { console.log(e.message); process.exit(1); });
