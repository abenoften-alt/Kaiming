import { test, expect, type Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';
import type { StubReply } from '../spikes/harness/pi-env.ts';

const reply: StubReply = {
  kind: 'text',
  text: '移动端收到这条消息。\n\n这里有一段足够长的正文，用来检查代码块和表格不会把页面撑宽。\n\n```ts\nconst mobile = true;\n```\n\n| 列 | 值 |\n|---|---|\n| 布局 | 手机 |',
};

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function boot(page: Page, harness: Harness): Promise<void> {
  if (harness.project === null) throw new Error('the mobile test needs a project');
  await page.addInitScript((seed: { path: string; id: string }) => {
    sessionStorage.setItem('kaiming.projectPath', seed.path);
    sessionStorage.setItem('kaiming.sessionId', seed.id);
    localStorage.setItem('kaiming.locale', 'zh-CN');
  }, { path: harness.project.projectPath, id: harness.project.sessionId });
  await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 20_000 });
}

async function noHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test('mobile shell exposes chat, sessions, ledger, workspace and files without a desktop rail', async ({ page }) => {
  test.setTimeout(90_000);
  const harness = await startHarness({ model: [reply, reply] });
  try {
    await boot(page, harness);
    await expect(page.locator('[data-testid="v6-mobile-nav"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-rail"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="v6-settings-button"]')).toHaveCount(0);
    await noHorizontalOverflow(page);

    const composer = await page.locator('[data-testid="composer"]').boundingBox();
    const nav = await page.locator('[data-testid="v6-mobile-nav"]').boundingBox();
    expect(composer).not.toBeNull();
    expect(nav).not.toBeNull();
    expect((composer?.y ?? 0) + (composer?.height ?? 0)).toBeLessThan(nav?.y ?? 0);

    await page.locator('[data-testid="v6-mobile-sessions"]').click();
    await expect(page.locator('.mobile-drawer')).toBeVisible();
    await expect(page.locator('[data-testid="v6-mobile-sessions-close"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mobile-drawer')).toHaveCount(0);
    await page.locator('[data-testid="v6-mobile-sessions"]').click();
    await expect(page.locator('.mobile-drawer .rail')).toBeVisible();
    await page.locator('.mobile-drawer [data-testid="session-rename"]').first().click();
    await expect(page.locator('.mobile-drawer .srn')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mobile-drawer')).toBeVisible();
    await expect(page.locator('.mobile-drawer .ss-actions').first()).toBeVisible();
    await page.locator('[data-testid="v6-mobile-sessions-close"]').click();
    await expect(page.locator('.mobile-drawer')).toHaveCount(0);

    await page.locator('[data-testid="v6-ledger-button"]').click();
    await expect(page.locator('.ledger')).toBeVisible();
    const ledger = await page.locator('.ledger').boundingBox();
    expect(ledger?.width ?? 0).toBeGreaterThan(340);
    expect(ledger?.height ?? 0).toBeLessThanOrEqual(796);
    await page.locator('.ledger-close').click();
    await expect(page.locator('.ledger')).toHaveCount(0);

    await page.locator('[data-testid="composer"]').fill('移动端测试');
    await page.locator('[data-testid="composer"]').press('Enter');
    await expect(page.locator('.chat-main .transcript')).toContainText('移动端收到这条消息', { timeout: 20_000 });
    await noHorizontalOverflow(page);

    await page.locator('[data-testid="v6-mobile-nav-workspace"]').click();
    await expect(page.locator('[data-testid="v6-workspace"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="workspace-main"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-mobile-nav-workspace"]')).toHaveAttribute('aria-current', 'page');
    await noHorizontalOverflow(page);

    await page.locator('[data-testid="v6-mobile-nav-files"]').click();
    await expect(page.locator('[data-testid="v6-files"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.fv-body')).toBeVisible();
    const fvHeader = await page.locator('.fv-header').boundingBox();
    const fvBody = await page.locator('.fv-body').boundingBox();
    expect((fvHeader?.y ?? 0) + (fvHeader?.height ?? 0)).toBeLessThanOrEqual((fvBody?.y ?? 0) + 1);
    await noHorizontalOverflow(page);

    await page.goto(`${harness.baseUrl}/v6/settings/providers?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-settings"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-mobile-nav"]')).toHaveCount(0);
  } finally {
    await harness.close();
  }
});

test('mobile Task strip keeps the current phase and hides the desktop phase rail', async ({ page }) => {
  test.setTimeout(60_000);
  const create = JSON.stringify({
    op: 'create',
    type: 'write',
    workKind: 'implement',
    requiresTest: true,
    goal: '移动端 Task 条',
    scope: 'kaiming/webapp/src/v6/chat',
    verificationProfile: 'focused',
    planMarkdown: '# 移动端 Task\n\n## 验收\n- 当前阶段可见\n',
  });
  const update = JSON.stringify({ op: 'update', phase: 'develop', summary: '进入开发' });
  const harness = await startHarness({
    model: [
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: create }] },
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: update }] },
      { kind: 'slow_text', text: 'waiting', chunks: 4, delayMs: 200 },
    ],
  });
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('开始移动端 Task');
    await page.locator('[data-testid="composer"]').press('Enter');
    const strip = page.locator('[data-testid="v6-task-strip"]');
    await expect(strip).toBeVisible({ timeout: 25_000 });
    const current = strip.locator('[data-testid="v6-task-strip-current"]');
    await expect(current).toBeVisible();
    await expect(current).toContainText('开发', { timeout: 10_000 });
    await expect(strip.locator('[data-testid="v6-task-phases"]')).toBeHidden();
    await noHorizontalOverflow(page);
  } finally {
    await harness.close();
  }
});
