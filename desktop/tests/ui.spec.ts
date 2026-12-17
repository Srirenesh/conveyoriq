import { test, expect } from '@playwright/test';
import path from 'node:path';

test('ConveyorIQ UI visual inspection', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
        pageErrors.push(error.message);
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('#root')).toBeVisible();

    await page.screenshot({
        path: path.resolve(__dirname, '..', 'test-results', 'dashboard.png'),
        fullPage: true,
    });

    expect(pageErrors).toEqual([]);
});


