// Renders the balloon title letters and embeds them in squishy/index.html, so the page stays a single file.
// Run after changing the word or the colours:
//   node squishy/tools/bake-letters.js SQUISHY "#ff2e88,#ff7a1a,#ffd21f,#6fe832,#16c8ff,#3d5bff,#b04dff"
// Needs Playwright (npm i playwright) and an internet connection for the Anton font.
// Then set WORD in squishy/index.html to the same word.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WORD = (process.argv[2] || 'SQUISHY').toUpperCase();
const COLOURS = (process.argv[3] || '#ff2e88,#ff7a1a,#ffd21f,#6fe832,#16c8ff,#3d5bff,#b04dff').split(',');
const PX = 1000;      // render font size in pixels (the page shows them at ~250–1500px)
const PAGE = path.join(__dirname, '..', 'index.html');

// The balloon look: puff the letter out, dome it, then light it from the top left (azimuth 225).
// Sizes are in pixels for a 430px font and get scaled to PX.
const k = PX / 430;
const FILTER = `
<svg width="0" height="0" style="position:absolute"><filter id="balloon" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
  <feMorphology in="SourceAlpha" operator="dilate" radius="${6 * k}" result="fat"/>
  <feGaussianBlur in="fat" stdDeviation="${9 * k}" result="soft"/>
  <feComponentTransfer in="soft" result="shape"><feFuncA type="linear" slope="4" intercept="-1.6"/></feComponentTransfer>
  <feGaussianBlur in="shape" stdDeviation="${16 * k}" result="bump"/>
  <feMorphology in="SourceGraphic" operator="dilate" radius="${24 * k}" result="paint"/>
  <feComposite in="paint" in2="shape" operator="in" result="base"/>
  <feDiffuseLighting in="bump" surfaceScale="${22 * k}" diffuseConstant="1.15" lighting-color="#fff" result="diffuseRaw">
    <feDistantLight azimuth="225" elevation="38"/></feDiffuseLighting>
  <feGaussianBlur in="diffuseRaw" stdDeviation="${3 * k}" result="diffuse"/>
  <feBlend in="base" in2="diffuse" mode="multiply" result="shaded"/>
  <feComposite in="shaded" in2="base" operator="arithmetic" k1="0" k2=".75" k3=".45" k4="0" result="vivid"/>
  <feSpecularLighting in="bump" surfaceScale="${22 * k}" specularConstant="1.3" specularExponent="22" lighting-color="#fff" result="specRaw">
    <feDistantLight azimuth="225" elevation="50"/></feSpecularLighting>
  <feGaussianBlur in="specRaw" stdDeviation="${2.4 * k}" result="spec"/>
  <feComposite in="spec" in2="shape" operator="in" result="shine"/>
  <feComposite in="vivid" in2="shine" operator="arithmetic" k1="0" k2="1" k3=".9" k4="0" result="lit"/>
  <feComposite in="lit" in2="shape" operator="in"/>
</filter></svg>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><link href="https://fonts.googleapis.com/css2?family=Anton&display=block" rel="stylesheet">${FILTER}`);
  await page.evaluate(() => document.fonts.load('100px Anton'));
  const images = await page.evaluate(({ WORD, COLOURS, PX }) => {
    const font = `${PX}px Anton`;
    const pad = PX * .14;                                    // room for the puff and the shadow
    const m = document.createElement('canvas').getContext('2d'); m.font = font;
    const metrics = [...WORD].map(ch => m.measureText(ch));
    const asc = Math.max(...metrics.map(t => t.actualBoundingBoxAscent));
    const desc = Math.max(...metrics.map(t => t.actualBoundingBoxDescent));
    const h = Math.ceil(asc + desc + pad * 2);
    return [...WORD].map((ch, i) => {
      const w = Math.ceil(metrics[i].width + pad * 2);
      const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
      const t = tmp.getContext('2d');
      t.filter = 'url(#balloon)'; t.font = font; t.fillStyle = COLOURS[i % COLOURS.length];
      t.fillText(ch, pad, pad + asc);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.filter = `drop-shadow(${PX * .04}px ${PX * .07}px ${PX * .05}px rgba(0,0,0,.6))`;
      g.drawImage(tmp, 0, 0);
      return c.toDataURL('image/webp', .9);
    });
  }, { WORD, COLOURS, PX });
  const html = fs.readFileSync(PAGE, 'utf8');
  const marker = /\/\*LETTERS\*\/[\s\S]*?\/\*END\*\//;
  if (!marker.test(html)) throw new Error('Could not find /*LETTERS*/ ... /*END*/ in index.html');
  fs.writeFileSync(PAGE, html.replace(marker, () => `/*LETTERS*/${JSON.stringify(images)}/*END*/`));
  console.log(`Embedded ${images.length} letters for "${WORD}" in ${PAGE}`);
  await browser.close();
})();
