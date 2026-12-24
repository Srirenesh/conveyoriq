import { test, expect } from '@playwright/test';

test.describe('ConveyorIQ Mobile UI', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('renders login screen cleanly on Android phone viewport', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/#/login');
    await expect(page.getByRole('status', { name: /Launching ConveyorIQ/i })).toBeVisible();
    await expect(page.getByRole('status', { name: /Launching ConveyorIQ/i })).toBeHidden({ timeout: 5000 });
    await expect(page.getByRole('heading', { name: 'ConveyorIQ' })).toBeVisible();
    await expect(page.locator('input[name="serverUrl"]')).toHaveCount(0);
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sign In$/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test('opens mobile navigation drawer when authenticated', async ({ page }) => {
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'test-admin',
          username: 'admin',
          email: 'admin@conveyoriq.local',
          full_name: 'Mobile Admin',
          role: 'Administrator',
          specialization: 'System Administration',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
        }),
      });
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) {
        await route.fallback();
        return;
      }
      if (url.endsWith('/conveyor-types')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 1,
              code: 'belt',
              name: 'Belt Conveyor',
              description: 'Flat and troughed belt systems',
              default_parameters: {},
              is_active: true,
            },
          ]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem(
        'conveyoriq.config.v1',
        JSON.stringify({ serverUrl: 'http://192.168.1.7:8000' }),
      );
      window.localStorage.setItem(
        'conveyoriq.session.v1',
        JSON.stringify({
          accessToken: 'test-access-token',
          refreshToken: 'test-refresh-token',
          username: 'admin',
        }),
      );
    });

    await page.goto('/#/');
    await expect(page.getByText('Belt Conveyor').first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: /Mobile quick navigation/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    const menuButton = page.getByRole('button', { name: /Open navigation menu/i });
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(page.getByRole('button', { name: /Sign Out/i })).toBeVisible();
  });

  test('displays in-app update notification banner when server has newer version', async ({ page }) => {
    await page.route('**/api/v1/updates/latest', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          version: '9.9.9',
          version_code: 99,
          release_notes: ['New mobile dashboard improvements'],
          android: {
            available: true,
            filename: 'ConveyorIQ-mobile-9.9.9.apk',
            size_bytes: 4_500_000,
            sha256: 'abc123',
            download_path: '/api/v1/updates/android/download',
          },
          windows: {
            available: false,
            filename: null,
            size_bytes: 0,
            sha256: null,
            download_path: '/api/v1/updates/windows/download',
          },
        }),
      });
    });

    await page.goto('/#/login');
    await expect(page.getByRole('status', { name: /Launching ConveyorIQ/i })).toBeHidden({ timeout: 5000 });
    const dialog = page.getByRole('dialog', { name: /ConveyorIQ app update available/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Update Available: v9\.9\.9/i)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Update Now/i })).toBeVisible();
  });

  test('keeps session and shows reconnect banner on transient network failure', async ({ page }) => {
    await page.route('**/api/v1/**', async (route) => {
      await route.abort('failed');
    });

    await page.addInitScript(() => {
      window.localStorage.setItem(
        'conveyoriq.config.v1',
        JSON.stringify({ serverUrl: 'http://192.168.1.7:8000' }),
      );
      window.localStorage.setItem(
        'conveyoriq.session.v1',
        JSON.stringify({
          accessToken: 'test-access-token',
          refreshToken: 'test-refresh-token',
          username: 'admin',
          user: {
            id: 'test-admin',
            username: 'admin',
            email: 'admin@conveyoriq.com',
            full_name: 'Mobile Admin',
            role: 'Administrator',
            specialization: 'System Administration',
            is_active: true,
            created_at: '2026-01-01T00:00:00Z',
          },
        }),
      );
    });

    await page.goto('/#/');
    await expect(page.getByRole('status', { name: /Launching ConveyorIQ/i })).toBeHidden({ timeout: 5000 });
    await expect(page).not.toHaveURL(/#\/login/);
    await expect(page.getByText(/Server unreachable/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Retry Now/i })).toBeVisible();
  });

  test('shows retry and expandable server address only when login cannot reach server', async ({ page }) => {
    await page.route('**/api/v1/auth/login', async (route) => {
      await route.abort('failed');
    });

    await page.goto('/#/login');
    await expect(page.getByRole('status', { name: /Launching ConveyorIQ/i })).toBeHidden({ timeout: 5000 });
    await expect(page.locator('input[name="serverUrl"]')).toHaveCount(0);

    await page.locator('input[name="username"]').fill('admin');
    await page.locator('input[type="password"]').fill('ValidPass123');
    await page.getByRole('button', { name: /^Sign In$/i }).click();

    await expect(page.getByText(/Cannot reach central server/i)).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('button', { name: /Retry Connection/i })).toBeVisible();
    await page.getByRole('button', { name: /Change server address/i }).click();
    await expect(page.locator('input[name="serverUrl"]')).toBeVisible();
  });
});
