// Draws the app icons with headless Chromium: npm run icons
import { chromium } from 'playwright';

const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <rect width="100" height="100" fill="#2f7d32"/>
  <g transform="translate(50 50) scale(${1 - pad}) translate(-50 -50)">
    <ellipse cx="50" cy="86" rx="30" ry="5" fill="#0003"/>
    <g transform="rotate(-24 50 84)">
      <path d="M41 84 V48 Q41 42 46 38 L47 22 H53 L54 38 Q59 42 59 48 V84 Z" fill="#a8e063" stroke="#1b3d14" stroke-width="2.5"/>
      <rect x="41" y="56" width="18" height="12" fill="#f5e6b8"/>
    </g>
    <circle cx="74" cy="30" r="11" fill="#ffd400" stroke="#1b3d14" stroke-width="2.5"/>
  </g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, pad] of [['icon-192', 192, 0.05], ['icon-512', 512, 0.05], ['maskable-512', 512, 0.25]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${svg(pad)}</body>`);
  await page.screenshot({ path: `public/icons/${file}.png` });
}
await browser.close();
