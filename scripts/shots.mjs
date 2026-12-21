// Screenshots of the dashboard in fake mode (test data, no login), light and dark.
// Usage: node scripts/shots.mjs <outDir> [baseUrl]. Needs PRAMAN_HOME for Playwright.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const { chromium } = createRequire(join(process.env.PRAMAN_HOME, 'package.json'))('playwright');
const [out, base = 'http://localhost:5199/'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const pages = [['floor', 'running'], ['floor', 'blocked'], ['decisions', 'ship'], ['setup', 'running'], ['work', 'done'], ['costs', 'done']];
const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  const page = await ctx.newPage();
  for (const [route, scene] of pages) {
    await page.goto(`${base}?scene=${scene}#/${route}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, `${route}-${scene}-${scheme}.png`), fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log('saved', pages.length * 2, 'screenshots to', out);
