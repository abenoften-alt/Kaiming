import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';

async function boot(page: Page, harness: Harness): Promise<void> {
  const project = harness.project;
  if (project === null) throw new Error('the v6 browser suite needs a seeded project');
  await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(project.projectId)}`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="v6-rail"]')).toBeVisible({ timeout: 20_000 });
}

test('v6 renders every page from the real project', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await expect(page.locator('[data-testid="v6-chat"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="composer"]')).toBeVisible();

    await page.goto(`${harness.baseUrl}/v6/inbox?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-inbox-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-inbox-page"]')).toContainText('等你决定');

    await page.goto(`${harness.baseUrl}/v6/project?tab=board&project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('项目');
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('还没有待办', { timeout: 20_000 });

    await page.goto(`${harness.baseUrl}/v6/project?tab=tasks&project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('没有匹配的 Task', { timeout: 20_000 });

    await page.goto(`${harness.baseUrl}/v6/files?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-files"]')).toBeVisible({ timeout: 20_000 });

    await page.goto(`${harness.baseUrl}/v6/workspace?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-workspace"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-workspace"]')).toContainText('Git 工作区');

    await page.goto(`${harness.baseUrl}/v6/settings/providers?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-settings"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="providers"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="providers"]')).toContainText('Providers');

    await page.goto(`${harness.baseUrl}/v6/welcome`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-welcome"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="onboard-step-model"]')).toBeVisible();
  } finally {
    await harness.close();
  }
});

test('v6 has no horizontal overflow at the phone floor', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/v6', '/v6/inbox', '/v6/project?tab=board', '/v6/project?tab=tasks', '/v6/files', '/v6/workspace', '/v6/settings/providers', '/v6/welcome']) {
      const target = new URL(path, harness.baseUrl);
      if (harness.project !== null) target.searchParams.set('project', harness.project.projectId);
      await page.goto(target.toString(), { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      const width = await page.evaluate(() => ({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth }));
      expect(width.scroll, path).toBeLessThanOrEqual(width.inner);
    }
  } finally {
    await harness.close();
  }
});

test('v6 streams a model reply into the transcript', async ({ page }) => {
  const harness = await startHarness({
    model: [{ kind: 'slow_text', text: '流式渲染测试通过：文本、标点和中文混排。', chunks: 4, delayMs: 180 }],
  });
  try {
    await boot(page, harness);
    const composer = page.locator('[data-testid="composer"]');
    await expect(composer).toBeVisible({ timeout: 20_000 });
    await composer.fill('流式渲染测试');
    await page.keyboard.press('Enter');
    await expect(page.locator('.transcript')).toContainText('流式渲染', { timeout: 8000 });
    await expect(page.locator('.transcript')).toContainText('流式渲染测试通过：文本、标点和中文混排。', { timeout: 15_000 });
  } finally {
    await harness.close();
  }
});

test('v6 first run shows onboarding', async ({ page }) => {
  const harness = await startHarness({ seedProject: false });
  try {
    await page.goto(`${harness.baseUrl}/v6`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-welcome"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="onboard-step-model"]')).toBeVisible();
    await expect(page.locator('[data-testid="onboard-step-project"]')).toBeVisible();
  } finally {
    await harness.close();
  }
});

test('v6 answers a question card and continues the same run', async ({ page }) => {
  const harness = await startHarness({
    model: [
      {
        kind: 'tool_calls',
        calls: [
          {
            name: 'question',
            arguments: JSON.stringify({
              method: 'select',
              title: '验证码走短信还是邮件？',
              message: '影响规格里的发送通道与测试方式。',
              options: ['邮件', '短信'],
            }),
          },
        ],
      },
      { kind: 'text', text: '好的，按邮件处理。' },
    ],
  });
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('请开始设计验证码');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="question-panel"]')).toBeVisible({ timeout: 15_000 });
    await page.locator('.ask .opt').filter({ hasText: '邮件' }).click();
    await expect(page.locator('.transcript')).toContainText('好的，按邮件处理。', { timeout: 15_000 });
  } finally {
    await harness.close();
  }
});

test('v6 session rail renames, archives and restores a conversation', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    const row = page.locator('.ss-wrap').first();
    await row.hover();
    await row.locator('[data-testid="session-rename"]').click();
    await page.locator('.srn').fill('改名后的会话');
    await page.keyboard.press('Enter');
    await expect(page.locator('.ss').first()).toContainText('改名后的会话', { timeout: 15_000 });

    await page.locator('.ss-wrap').first().hover();
    await page.locator('.ss-wrap').first().locator('[data-testid="session-archive"]').click();
    await expect(page.locator('.rail')).toContainText('已归档 · 1', { timeout: 15_000 });
    await page.getByRole('button', { name: '已归档 · 1' }).click();
    await page.locator('.ss-wrap').first().hover();
    await page.locator('.rail [aria-label="恢复"]').click();
    await expect(page.locator('.rail')).toContainText('其他会话 · 1', { timeout: 15_000 });
    await expect(page.locator('.rail')).not.toContainText('已归档 · 1');
  } finally {
    await harness.close();
  }
});

test('v6 composer accepts attachments and enforces the limit', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const input = page.locator('input[type="file"]');
    await input.setInputFiles([
      { name: 'one.png', mimeType: 'image/png', buffer: png },
      { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
      { name: 'three.txt', mimeType: 'text/plain', buffer: Buffer.from('three') },
      { name: 'four.txt', mimeType: 'text/plain', buffer: Buffer.from('four') },
      { name: 'five.txt', mimeType: 'text/plain', buffer: Buffer.from('five') },
      { name: 'six.txt', mimeType: 'text/plain', buffer: Buffer.from('six') },
    ]);
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(6, { timeout: 15_000 });
    await expect(page.locator('[data-testid="v6-attachment"] img')).toHaveCount(1);
    await input.setInputFiles([{ name: 'seven.txt', mimeType: 'text/plain', buffer: Buffer.from('seven') }]);
    await expect(page.locator('.comp')).toContainText('一条消息最多 6 个附件。', { timeout: 15_000 });
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(6);
    await page.getByLabel('移除附件').first().click();
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(5);
  } finally {
    await harness.close();
  }
});

test('v6 settings tabs and provider dialog render from the real config', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await page.goto(`${harness.baseUrl}/v6/settings/providers?project=${harness.project?.projectId ?? ''}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="providers"]')).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-testid="add-provider"]').click();
    await expect(page.locator('[data-testid="provider-form"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="provider-form"]')).toHaveCount(0);

    await page.locator('[data-testid="settings-tab-models"]').click();
    await expect(page.locator('[data-testid="models"]')).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-testid="settings-tab-usage"]').click();
    await expect(page.locator('[data-testid="usage"]')).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-testid="settings-tab-appearance"]').click();
    await expect(page.locator('[data-testid="appearance"]')).toBeVisible();
    await page.locator('[data-testid="theme-dark"]').click();
    await expect(page.locator('.km.dark')).toHaveCount(1);
    await page.locator('[data-testid="theme-light"]').click();
    await expect(page.locator('.km.dark')).toHaveCount(0);
  } finally {
    await harness.close();
  }
});

test('v6 shows a model failure banner', async ({ page }) => {
  const harness = await startHarness({
    model: [{ kind: 'http_error', status: 429, message: 'quota exhausted' }],
  });
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('触发一次失败');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="v6-input-error"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-testid="v6-input-error"]')).toContainText('运行失败');
  } finally {
    await harness.close();
  }
});
