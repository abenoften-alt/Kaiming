import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';

async function boot(page: Page, harness: Harness): Promise<void> {
  const project = harness.project;
  if (project !== null) {
    await page.addInitScript((seed: { projectId: string; sessionId: string }) => {
      sessionStorage.setItem('v6.projectId', seed.projectId);
      sessionStorage.setItem(`v6.session.${seed.projectId}`, seed.sessionId);
    }, { projectId: project.projectId, sessionId: project.sessionId });
  }
  await page.goto(`${harness.baseUrl}/v6`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="v6-rail"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 15_000 });
}

test('v6 session rows expose rename, archive, restore and cleanup', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    await page.locator('.ss').first().hover();
    await page.once('dialog', (dialog) => dialog.accept('改名后的会话'));
    await page.locator('[aria-label="改名"]').first().click();
    await expect(page.locator('.ss').first()).toContainText('改名后的会话', { timeout: 15_000 });

    await page.locator('.ss').first().hover();
    await page.locator('[aria-label="归档"]').first().click();
    await expect(page.locator('.rail')).toContainText('已归档 · 1', { timeout: 15_000 });

    await page.locator('.ss').first().hover();
    await page.locator('[aria-label="恢复"]').first().click();
    await expect(page.locator('.rail')).toContainText('其他会话 · 1', { timeout: 15_000 });
    await expect(page.locator('.rail')).not.toContainText('已归档 · 1');

    await page.locator('.ss').first().hover();
    await page.locator('[aria-label="清理"]').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[aria-label="清理会话"]')).toBeVisible();
    await expect(page.locator('[aria-label="清理会话"]')).toContainText('不可恢复');
    await page.locator('[aria-label="清理会话"]').getByText('确认清理').click();
    await expect(page.locator('.ss')).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await harness.close();
  }
});

test('v6 composer accepts image attachments and enforces the limit', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const input = page.locator('input[type="file"]');
    await input.setInputFiles([
      { name: 'one.png', mimeType: 'image/png', buffer: png },
      { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment two') },
      { name: 'three.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment three') },
      { name: 'four.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment four') },
      { name: 'five.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment five') },
      { name: 'six.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment six') },
    ]);
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(6, { timeout: 15_000 });
    await expect(page.locator('img[alt="附件图片"]')).toHaveCount(1);
    await input.setInputFiles([{ name: 'seven.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment seven') }]);
    await expect(page.locator('.v6')).toContainText('一条消息最多 6 个附件。', { timeout: 15_000 });
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(6);
    await page.locator('[aria-label="移除附件"]').first().click();
    await expect(page.locator('[data-testid="v6-attachment"]')).toHaveCount(5);
  } finally {
    await harness.close();
  }
});

test('v6 renders slow model replies incrementally', async ({ page }) => {
  const harness = await startHarness({
    model: [{ kind: 'slow_text', text: '流式渲染测试通过：文本、标点和中文混排。', chunks: 4, delayMs: 180 }],
  });
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('流式渲染测试');
    await page.keyboard.press('Enter');
    await expect(page.locator('.transcript')).toContainText('流式渲染', { timeout: 5000 });
    await expect(page.locator('.transcript')).toContainText('流式渲染测试通过：文本、标点和中文混排。', { timeout: 10_000 });
    await expect(page.locator('.transcript').locator('text=流式渲染测试通过：文本、标点和中文混排。')).toHaveCount(1, { timeout: 10_000 });
  } finally {
    await harness.close();
  }
});
