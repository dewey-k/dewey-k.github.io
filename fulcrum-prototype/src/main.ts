import Phaser from 'phaser';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/jetbrains-mono/latin-800.css';
import pretendardUrl from 'pretendard/dist/web/variable/woff2/PretendardVariable.woff2?url';
import './style.css';
import { GameScene } from './GameScene';
import { UI } from './ui';

async function loadFonts() {
  try {
    const face = new FontFace('Pretendard Variable', `url(${pretendardUrl}) format('woff2-variations')`, {
      weight: '45 920',
    });
    document.fonts.add(await face.load());
    // Phaser draws text to canvas: make sure the mono face is ready before the first label
    await Promise.all([document.fonts.load('800 28px "JetBrains Mono"'), document.fonts.load('600 14px "Pretendard Variable"')]);
  } catch {
    /* fall back to system fonts */
  }
}

async function boot() {
  await loadFonts();
  const ui = new UI();
  const game = new Phaser.Game({
    type: Phaser.WEBGL,
    parent: 'game',
    backgroundColor: '#06070c',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    input: { gamepad: true },
    render: { antialias: true, powerPreference: 'high-performance' },
    fps: { target: 60 },
    banner: false,
  });
  game.scene.add('game', GameScene, true, { ui });
}

boot();
