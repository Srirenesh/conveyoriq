import { test, expect } from '@playwright/test';

test('Login form does not expose password', async ({ page }) => {
  await page.goto('/#/login');

  const password = page.locator('input[type="password"]');

  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute('type', 'password');
});

test('Application does not expose debug errors', async ({ page }) => {
  const errors: string[] = [];

  page.on('pageerror', (error) => {
    errors.push(error.message);
  });

  await page.goto('/');

  await expect(page.locator('body')).toBeVisible();

  expect(errors).toHaveLength(0);
});
