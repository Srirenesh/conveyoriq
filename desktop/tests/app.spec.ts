import { test, expect, _electron as electron } from '@playwright/test';
import path from 'node:path';

test('ConveyorIQ launches successfully', async () => {
  const launchEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') {
      launchEnv[k] = v;
    }
  }

  const app = await electron.launch({
    args: [path.resolve(__dirname, '..')],
    env: launchEnv,
  });

  try {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await expect(window).toHaveTitle(/ConveyorIQ/i);

    await window.screenshot({
      path: path.resolve(__dirname, '..', 'test-results', 'conveyoriq-dashboard.png'),
    });
  } finally {
    await app.close();
  }
});
