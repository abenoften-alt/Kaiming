import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';

/**
 * The v6 shell is a separate place, not a rewrite of the current page. These tests pin the route
 * boundary and the five v6 destinations to real server data, so the classic shell can keep its
 * own regression suite while the new one is reviewed.
 */
async function boot(page: Page, harness: Harness): Promise<void> {
  const project = harness.project;
  await page.addInitScript((seed: { projectPath: string | null; sessionId: string | null }) => {
    if (seed.projectPath !== null) sessionStorage.setItem('kaiming.projectPath', seed.projectPath);
    if (seed.sessionId !== null) sessionStorage.setItem('kaiming.sessionId', seed.sessionId);
  }, { projectPath: project?.projectPath ?? null, sessionId: project?.sessionId ?? null });
  await page.goto(`${harness.baseUrl}/v6`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('.v6-top')).toBeVisible({ timeout: 15_000 });
}

test('v6 shell renders project, chat, project, workspace, files and settings from the server', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await expect(page.locator('[data-testid="v6-nav-chat"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-workspace-summary"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-project-tab"]').first()).toBeVisible();

    await page.goto(`${harness.baseUrl}/v6/project?tab=board`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('项目');
    await expect(page.locator('[data-testid="v6-backlog-add"]')).toBeVisible();

    await page.goto(`${harness.baseUrl}/v6/project?tab=tasks`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-task-row"]')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('没有匹配的 Task');

    await page.goto(`${harness.baseUrl}/v6/workspace`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-workspace"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-workspace"]')).toContainText('Git 工作区');

    await page.goto(`${harness.baseUrl}/v6/files`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-files"]')).toBeVisible();
    await expect(page.locator('[data-testid="file-viewer"]')).toBeVisible();

    await page.goto(`${harness.baseUrl}/v6/settings/providers`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-settings-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="providers"]')).toBeVisible();
  } finally {
    await harness.close();
  }
});

test('v6 has no horizontal overflow at the phone floor', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/v6', '/v6/project?tab=board', '/v6/project?tab=tasks', '/v6/workspace', '/v6/files']) {
      await page.goto(`${harness.baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
      const width = await page.evaluate(() => ({
        inner: window.innerWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(width.scroll, path).toBeLessThanOrEqual(width.inner);
    }
  } finally {
    await harness.close();
  }
});


test('v6 first run shows the onboarding provider form and project add', async ({ page }) => {
  const harness = await startHarness({ seedProject: false });
  try {
    await page.goto(`${harness.baseUrl}/v6`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-welcome"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-testid="provider-form"]')).toBeVisible();
    await expect(page.getByText('添加项目')).toBeVisible();
  } finally {
    await harness.close();
  }
});
