import { test, expect, devices } from '@playwright/test';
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
    await page.getByRole('link', { name: 'PNG татах' }).click();
    const png = await pngPromise;
    expect(png.suggestedFilename()).toBe('rainy-qr.png');
    const url = await page.getByRole('link', { name: /Нийтийн хуудсыг нээх/ }).getAttribute('href');
    const context = await browser.newContext(devices['Pixel 7']);
    try {
      const mobile = await context.newPage();
      const preview = mobile.waitForResponse(response => response.url().endsWith('/preview'));
      await mobile.goto(url);
      await expect(mobile.getByRole('heading', { name: 'Танилцуулга.pdf' })).toBeVisible();
      expect((await preview).headers()['content-type']).toBe('application/pdf');
      expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBe(mobile.viewportSize().width);
      const downloadPromise = mobile.waitForEvent('download');
      await mobile.getByRole('button', { name: /PDF татах/ }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('Танилцуулга.pdf');
      expect(await readFile(await download.path())).toEqual(pdf());
      await page.getByRole('button', { name: 'Хаах' }).click();
      await page.getByRole('button', { name: 'Шинэчлэх' }).click();
      await expect(page.getByRole('cell', { name: 'PDF татсан' })).toBeVisible();
      await page.getByRole('button', { name: 'Удирдах' }).click();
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
