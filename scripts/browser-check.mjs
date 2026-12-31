import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../server/http/app.mjs';
import { fixturePng } from './icons.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sizes = [
  [390, 844],
  [768, 1024],
  [1440, 900],
];
const screenshots =
  process.env.FOLIO_SCREENSHOTS || path.join(os.tmpdir(), 'folio-responsive');
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-responsive-'));
const media = path.join(fixture, 'media');
const data = path.join(fixture, 'data');

for (let i = 0; i < 105; i++) {
  const subject = i === 0 ? 'Clara Lin' : `Subject${i}`;
  const album = path.join(
    media,
    'Studio-Editorial',
    `No.${1300 + i} ${subject}`,
  );
  await fs.mkdir(album, { recursive: true });
  for (let j = 0; j < (i === 0 ? 12 : 2); j++)
    await fs.writeFile(
      path.join(album, j === 0 ? 'cover.png' : `${j}.png`),
      fixturePng(64),
    );
}
for (let i = 0; i < 4; i++) {
  const album = path.join(
    media,
    'Studio-Editorial',
    `No.${1000 + i} Clara Lin`,
  );
  await fs.mkdir(album, { recursive: true });
  await fs.writeFile(path.join(album, 'cover.png'), fixturePng(64));
}
const videos = path.join(media, 'Studio-Film');
await fs.mkdir(videos, { recursive: true });
for (const name of ['HD1300 Clara Lin.mp4', 'HD1301 Clara Lin.wmv'])
  await fs.writeFile(path.join(videos, name), 'local fixture');

const server = await createApp({
  mediaRoot: media,
  dataDir: data,
  dist: path.join(root, 'dist'),
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
await server.folio.refresh();
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
await fs.mkdir(screenshots, { recursive: true });
const results = [];

async function checkLayout(page, label, width) {
  await page.waitForTimeout(500);
  const metrics = await page.evaluate(() => ({
    innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    h1Count: document.querySelectorAll('h1').length,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${width} ${label} horizontal overflow: ${JSON.stringify(metrics)}`,
  );
  assert.ok(
    metrics.h1Count <= 1,
    `${width} ${label} has multiple h1 elements: ${metrics.h1Count}`,
  );
  results.push({ viewport: width, page: label, ...metrics });
  await page.screenshot({
    path: path.join(screenshots, `${width}-${label}.png`),
    fullPage: false,
  });
}

try {
  for (const [width, height] of sizes) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 768,
      hasTouch: width <= 768,
      deviceScaleFactor: 1,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/api/video/'))
        errors.push(`HTTP ${res.status()} ${res.url()}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto(url);
    await page.getByRole('heading', { name: 'Enter PIN' }).waitFor();
    const pinFocused = await page.evaluate(
      () =>
        document.activeElement ===
        document.querySelector('input[aria-label="PIN"]'),
    );
    assert.equal(pinFocused, true, `${width} PIN input should be auto-focused`);
    await checkLayout(page, 'pin', width);

    await page.getByRole('textbox', { name: 'PIN' }).fill('0000');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByRole('heading', { name: 'Studio Archive' }).waitFor();
    await page.locator('.model-card').first().waitFor();
    await checkLayout(page, 'archive', width);

    if (width === 1440) {
      assert.equal(await page.locator('.model-card').count(), 100);
      await page.getByRole('button', { name: 'Next page' }).click();
      assert.equal(await page.locator('.model-card').count(), 5);
      await page.getByRole('button', { name: 'Previous page' }).click();

      await page
        .locator('.model-card')
        .filter({ hasText: 'Clara Lin' })
        .getByRole('button', { name: 'Like Clara Lin' })
        .click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Unlike Clara Lin' })
          .getAttribute('aria-pressed'),
        'true',
      );
      await page
        .locator('.model-card')
        .filter({ hasText: 'Clara Lin' })
        .getByRole('button', { name: 'Mark Clara Lin' })
        .click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Unmark Clara Lin' })
          .getAttribute('aria-pressed'),
        'true',
      );

      await page.getByRole('button', { name: 'Switch to light theme' }).click();
      await page.waitForFunction(() =>
        document.documentElement.classList.contains('light'),
      );
      await checkLayout(page, 'archive-light', width);
      await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    }

    await page
      .locator('.model-card')
      .filter({ hasText: 'Clara Lin' })
      .locator('.card-media')
      .click();
    await page.getByRole('heading', { name: 'Clara Lin' }).waitFor();
    await checkLayout(page, 'model', width);

    await page.getByRole('tab', { name: /Films/ }).click();
    await page.locator('.video-list .card-media').first().waitFor();
    await page
      .locator('.video-list .video-card')
      .filter({ hasText: 'No.1301' })
      .locator('.card-media')
      .click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: /Photo sets/ }).click();
    await page.locator('.album-card .card-media').first().click();
    await page.getByRole('heading', { name: 'No.1300' }).waitFor();
    await checkLayout(page, 'album', width);

    await page
      .getByRole('button', { name: 'Open image 1', exact: true })
      .click();
    await page.getByRole('dialog', { name: 'Image viewer' }).waitFor();
    await checkLayout(page, 'lightbox', width);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Image viewer' })
      .waitFor({ state: 'hidden' });

    if (width >= 768) {
      await page.getByRole('button', { name: 'Settings' }).first().click();
    } else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Settings' })
        .click();
    }
    await page.getByRole('heading', { name: 'Settings' }).waitFor();
    await checkLayout(page, 'settings', width);

    assert.deepEqual(
      errors,
      [],
      `${width} console errors: ${errors.join(', ')}`,
    );
    await context.close();
  }
  console.log(JSON.stringify({ screenshots, results }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(fixture, { recursive: true, force: true });
}
