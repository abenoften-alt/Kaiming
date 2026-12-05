import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';
import type { StubReply } from '../spikes/harness/pi-env.ts';

const ARTIFACTS = fileURLToPath(new URL('./artifacts', import.meta.url));

const selectReply: StubReply = {
  kind: 'tool_calls',
  calls: [{
    name: 'question',
    arguments: JSON.stringify({
      method: 'select',
      title: '选择合并口径',
      message: '**推荐 A**\n\n- 方案 A：逐分支合并\n- 方案 B：队列合并\n\n推荐 A，因为当前只有单个写入分支。参考 [方案说明](docs/merge.md)。',
      options: ['方案 A', '方案 B'],
    }),
  }],
};

const inputReply: StubReply = {
  kind: 'tool_calls',
  calls: [{
    name: 'question',
    arguments: JSON.stringify({
      method: 'input',
      title: '补充目标分支',
      message: '请输入目标分支；按 Esc 稍后再回答。',
      placeholder: '目标分支',
    }),
  }],
};

async function attachScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = fileURLToPath(new URL(`./artifacts/${name}.png`, import.meta.url));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('a long question message is readable before and after the answer', async ({ page }, testInfo: TestInfo) => {
  const harness: Harness = await startHarness({ model: [selectReply, { kind: 'text', text: '已按方案 A 记录。' }] });
  try {
    if (harness.project === null) throw new Error('the question test needs a project');
    await page.addInitScript((seed: { path: string; id: string }) => {
      sessionStorage.setItem('kaiming.projectPath', seed.path);
      sessionStorage.setItem('kaiming.sessionId', seed.id);
      localStorage.setItem('kaiming.locale', 'zh-CN');
    }, { path: harness.project.projectPath, id: harness.project.sessionId });
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 20_000 });

    await harness.submitInput('请给出合并方案');
    const card = page.locator('[data-testid="question-panel"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText('选择合并口径');
    await expect(card).toContainText('方案 A：逐分支合并');
    await expect(card).toContainText('推荐 A');

    const message = card.locator('[data-testid="question-message"]');
    await expect(message).toHaveCount(1);
    const style = await message.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { overflowY: computed.overflowY, maxHeight: computed.maxHeight };
    });
    expect(['auto', 'scroll']).toContain(style.overflowY);
    expect(style.maxHeight).not.toBe('none');

    mkdirSync(ARTIFACTS, { recursive: true });
    await attachScreenshot(page, testInfo, 'question-message-before');
    await card.getByRole('link', { name: '方案说明' }).click();
    await expect(page).toHaveURL(/\/v6\/files/);
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await expect(card).toBeVisible();
    await page.goto(`${harness.baseUrl}/v6/inbox?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    const inbox = page.locator('[data-testid="v6-inbox-question"]').first();
    await expect(inbox).toContainText('推荐 A');
    await expect(inbox.locator('[data-testid="question-message"]')).toBeVisible();
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: /方案 A/ }).click();
    await expect(card).toHaveCount(0);

    const activity = page.locator('[data-testid="v6-tool-activity"]').first();
    await expect(activity).toBeVisible();
    await activity.locator(':scope > summary').click();
    const detail = page.locator('[data-testid="v6-question-tool"]').first();
    await expect(detail).toBeVisible();
    await detail.locator(':scope > summary').click();
    await expect(detail.locator('[data-testid="question-message"]')).toBeVisible();
    await expect(detail).toContainText('推荐 A');
    await expect(detail).toContainText('方案 A');
    await attachScreenshot(page, testInfo, 'question-message-after');
  } finally {
    await harness.close();
  }
});

test('Escape in an input question defers the card instead of hiding its only input', async ({ page }) => {
  const harness: Harness = await startHarness({ model: [inputReply, { kind: 'text', text: '已记录。' }] });
  try {
    if (harness.project === null) throw new Error('the input test needs a project');
    await page.addInitScript((seed: { path: string; id: string }) => {
      sessionStorage.setItem('kaiming.projectPath', seed.path);
      sessionStorage.setItem('kaiming.sessionId', seed.id);
      localStorage.setItem('kaiming.locale', 'zh-CN');
    }, { path: harness.project.projectPath, id: harness.project.sessionId });
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 20_000 });

    await harness.submitInput('请补充信息');
    const card = page.locator('[data-testid="question-panel"]');
    await expect(card).toBeVisible();
    const input = card.locator('input');
    await expect(input).toBeVisible();
    await input.focus();
    await page.keyboard.press('Escape');

    await expect(card).toHaveCount(0);
    await expect(page.locator('[data-testid="composer"]')).toBeVisible();
    const hidden = page.locator('.composer-area > .composer-inner > button').first();
    await expect(hidden).toBeVisible();
    await hidden.click();
    await expect(card.locator('input')).toBeVisible();
  } finally {
    await harness.close();
  }
});
