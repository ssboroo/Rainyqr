import { test, expect, devices } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { readFile } from 'node:fs/promises';
import { password, pdf, startServer } from './support.js';

test('admin upload, mobile QR landing, PDF response and download appear in history', async ({ page, browser }) => {
  const server = await startServer();
  try {
    await page.goto(server.url);
    await page.getByLabel('Нэвтрэх нэр').fill('admin');
    await page.getByLabel('Нууц үг').fill(password);
    await page.getByRole('button', { name: 'Нэвтрэх' }).click();
    await page.getByRole('button', { name: /PDF оруулах/ }).click();
    await page.getByLabel('PDF файл').setInputFiles({ name: 'Танилцуулга.pdf', mimeType: 'application/pdf', buffer: pdf() });
    await page.getByRole('button', { name: 'Оруулж QR үүсгэх' }).click();
    await expect(page.getByRole('img', { name: 'Баримтын QR код' })).toBeVisible();
    const pngPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'QR PNG' }).click();
    const png = await pngPromise;
    expect(png.suggestedFilename()).toBe('rainy-qr.png');
    const url = await page.getByRole('link', { name: /PDF хуудас/ }).getAttribute('href');
    const viber = await page.getByRole('link', { name: 'Viber' }).getAttribute('href');
    expect(new URL(viber).searchParams.get('text')).toContain(url);
    const telegram = await page.getByRole('link', { name: 'Telegram' }).getAttribute('href');
    expect(new URL(telegram).searchParams.get('url')).toBe(url);
    const cardPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'QR карт татах' }).click();
    const card = await cardPromise;
    expect(card.suggestedFilename()).toBe('rainy-qr-card.png');
    const image = PNG.sync.read(await readFile(await card.path()));
    expect(jsQR(new Uint8ClampedArray(image.data), image.width, image.height).data).toBe(url);
    const context = await browser.newContext(devices['Pixel 7']);
    try {
      const mobile = await context.newPage();
      const preview = mobile.waitForResponse(response => response.url().endsWith('/preview'));
      await mobile.goto(url);
      await expect(mobile.getByRole('heading', { name: 'Танилцуулга.pdf' })).toBeVisible();
      expect((await preview).headers()['content-type']).toBe('application/pdf');
    await expect(mobile.locator('#pdf-page')).toBeVisible();
      expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBe(mobile.viewportSize().width);
      const downloadPromise = mobile.waitForEvent('download');
      await mobile.getByRole('button', { name: /PDF татах/ }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('Танилцуулга.pdf');
      expect(await readFile(await download.path())).toEqual(pdf());
      await page.getByRole('button', { name: 'Хаах' }).click();
      await page.getByRole('link', { name: 'Хандалтын бүртгэл', exact: true }).click();
      await page.getByRole('button', { name: 'Шинэчлэх' }).click();
      await expect(page.getByRole('cell', { name: 'PDF татсан' })).toBeVisible();
      await page.getByRole('link', { name: 'Баримт бичиг', exact: true }).click();
      await page.getByRole('searchbox', { name: 'Баримт хайх' }).fill('Танилцуулга');
      const row = page.getByRole('row').filter({ hasText: 'Танилцуулга.pdf' });
      await expect(row).toBeVisible();
      await row.locator('summary').click();
      await row.getByRole('button', { name: 'Удирдах' }).click();
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: 'QR хүчингүй болгох' }).click();
      await expect(page.getByText('QR төлөв шинэчлэгдлээ.')).toBeVisible();
      await mobile.reload();
      await expect(mobile.getByRole('status')).toContainText('хүчингүй');
    } finally {
      await context.close();
    }
  } finally {
    await server.close();
  }
});
