import { test, expect } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';
import type { StubReply } from '../spikes/harness/pi-env.ts';

const slowReply: StubReply = {
  kind: 'slow_text',
  text: Array.from({ length: 120 }, (_, index) => `第 ${String(index)} 行：主管正在运行。`).join('\n\n'),
  chunks: 120,
  delayMs: 50,
};

test('the V6 rail moves a session into running and back without a reload', async ({ page }) => {
  const harness: Harness = await startHarness({ model: [slowReply] });
  try {
    if (harness.project === null) throw new Error('the rail activity test needs a project');
    await page.addInitScript((seed: { path: string; id: string }) => {
      sessionStorage.setItem('kaiming.projectPath', seed.path);
      sessionStorage.setItem('kaiming.sessionId', seed.id);
      localStorage.setItem('kaiming.locale', 'zh-CN');
    }, { path: harness.project.projectPath, id: harness.project.sessionId });
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="composer"]')).toBeEnabled({ timeout: 20_000 });

    const rail = page.locator('[data-testid="v6-rail"]');
    await expect(rail.getByText('运行中 · 0')).toBeVisible();
    await expect(rail.getByText('其他会话 · 1')).toBeVisible();

    await page.locator('[data-testid="composer"]').fill('写一段长的');
    await page.locator('[data-testid="composer"]').press('Enter');

    // No reload: the accept/claim invalidations must move the row into the live group.
    await expect(rail.getByText('运行中 · 1')).toBeVisible({ timeout: 5_000 });
    await expect(rail.getByText('其他会话 · 1')).toBeHidden();

    // The terminal invalidation moves it back; the page is still the original document.
    await expect(rail.getByText('运行中 · 0')).toBeVisible({ timeout: 20_000 });
    await expect(rail.getByText('其他会话 · 1')).toBeVisible();
  } finally {
    await harness.close();
  }
});
