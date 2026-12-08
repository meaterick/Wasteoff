// Capture the named campus views in scripts/campus-shots.json as PNG files, to compare a model
// against its reference photographs and against the previous version.
//
//   npm run campus:shots                          # every view, into .campus-shots/
//   npm run campus:shots -- engineering           # views whose name contains "engineering"
//   npm run campus:shots -- --out /tmp/after --size 1600x900 engineering-photo
//   npm run campus:shots -- --url http://127.0.0.1:5173/   # reuse a running `npm run dev`
//
// Needs Playwright's Chromium (`npx playwright install chromium` once, if it is not installed).
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (flag, fallback) => {
  const index = args.indexOf(flag);
  if (index < 0) return fallback;
  const [value] = args.splice(index, 2).slice(1);
  return value;
};
const out = resolve(option('--out', join(root, '.campus-shots')));
const [width, height] = option('--size', '1440x810').split('x').map(Number);
const scale = Number(option('--scale', '1'));
const settle = Number(option('--settle', '400'));
let url = option('--url');
const filters = args.filter(arg => !arg.startsWith('--'));

const { shots } = JSON.parse(await readFile(join(root, 'scripts/campus-shots.json'), 'utf8'));
const selected = shots.filter(shot => !filters.length || filters.some(filter => shot.name.includes(filter)));
if (!selected.length) {
  console.error(`'${filters.join(' ')}'에 맞는 시점이 없어요. scripts/campus-shots.json의 name을 확인하세요.`);
  process.exit(1);
}

const require = createRequire(import.meta.url);
let playwright;
for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
  try { playwright = require(name); break; } catch { /* try the next package name */ }
}
if (!playwright) {
  console.error('Playwright를 찾을 수 없어요. `npm i --no-save playwright && npx playwright install chromium` 후 다시 실행하세요.');
  process.exit(1);
}

let server;
if (!url) {
  const { createServer } = await import('vite');
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  url = server.resolvedUrls.local[0];
}

await mkdir(out, { recursive: true });
// Software WebGL keeps the capture reproducible on machines without a GPU, such as CI and cloud sessions.
const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on('pageerror', error => { failed = true; console.error(`[campus-preview] ${error.message}`); });
  page.on('console', message => { if (message.type() === 'error') console.error(`[campus-preview] ${message.text()}`); });
  const started = Date.now();
  await page.goto(new URL('campus-preview.html?capture', url).href);
  await page.waitForFunction(() => window.campusPreview, null, { timeout: 60_000 });
  await page.evaluate(() => window.campusPreview.ready);
  console.log(`캠퍼스를 불러왔어요 (${((Date.now() - started) / 1000).toFixed(1)}초).`);
  for (const shot of selected) {
    await page.evaluate(name => window.campusPreview.show(name), shot.name);
    await page.waitForTimeout(settle);
    await page.evaluate(name => window.campusPreview.show(name), shot.name);
    const file = join(out, `${shot.name}.png`);
    await page.screenshot({ path: file });
    const { calls, triangles } = await page.evaluate(() => window.campusPreview.stats());
    console.log(`${shot.label} → ${file} (드로우콜 ${calls}, 삼각형 ${(triangles / 1e6).toFixed(2)}M)`);
  }
} finally {
  await browser.close();
  await server?.close();
}
process.exit(failed ? 1 : 0);
