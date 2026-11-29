import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';

/**
 * v6 is an independent shell. These tests pin the route boundary, the API-backed pages and the
 * phone floor. The classic suite keeps testing the classic UI; no v6 selector may leak there.
 */
async function boot(page: Page, harness: Harness): Promise<void> {
  const project = harness.project;
  if (project !== null) {
    const seed = { projectId: project.projectId, sessionId: project.sessionId };
    await page.addInitScript((value: { projectId: string; sessionId: string }) => {
      sessionStorage.setItem('v6.projectId', value.projectId);
      sessionStorage.setItem(`v6.session.${value.projectId}`, value.sessionId);
    }, seed);
  }
  await page.goto(`${harness.baseUrl}/v6`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 15_000 });
  if (project !== null) await expect(page.locator('[data-testid="v6-rail"]')).toBeVisible({ timeout: 15_000 });
}

test('v6 shell renders project, chat, project, workspace, files and settings from the server', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await expect(page.locator('[data-testid="v6-workspace-summary"]')).toContainText('Git 工作区');
    await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 15_000 });

    await page.goto(`${harness.baseUrl}/v6/project?tab=board&project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('项目');
    await expect(page.locator('[data-testid="v6-backlog-add"]')).toBeVisible({ timeout: 20_000 });

    await page.goto(`${harness.baseUrl}/v6/project?tab=tasks&project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-task-row"]')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('没有符合条件的 Task');

    await page.goto(`${harness.baseUrl}/v6/workspace?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-workspace"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-workspace"]')).toContainText('Git 工作区');

    await page.goto(`${harness.baseUrl}/v6/files?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-files"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-files"]')).toContainText('只读。不执行文件，不渲染 HTML。');

    await page.goto(`${harness.baseUrl}/v6/settings/providers?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-settings-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-settings-page"]')).toContainText('Providers');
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
      const target = new URL(path, harness.baseUrl);
      if (harness.project !== null) target.searchParams.set('project', harness.project.projectId);
      await page.goto(target.toString(), { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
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
