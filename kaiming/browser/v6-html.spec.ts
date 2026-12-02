import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loginThroughUi, seedProjectSession, startHarness, type Harness } from './harness.ts';

async function boot(page: Page, harness: Harness): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('kaiming.locale', 'zh-CN');
  });
  const project = harness.project;
  if (project === null) throw new Error('the v6 browser suite needs a seeded project');
  await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(project.projectId)}`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="v6-rail"]')).toBeVisible({ timeout: 20_000 });
}

test('v6 is the default at / and switching projects never moves their tabs', async ({ page }) => {
  const harness = await startHarness();
  const secondDir = mkdtempSync(join(tmpdir(), 'kaiming-v6-tabs-'));
  try {
    if (harness.project === null) throw new Error('the v6 tab test needs a seeded project');
    mkdirSync(secondDir, { recursive: true });
    const second = await seedProjectSession(harness.baseUrl, harness.accessPassword, secondDir);

    // The bare root is v6 now; the classic shell lives at /classic.
    await page.addInitScript(() => {
      localStorage.setItem('kaiming.locale', 'zh-CN');
    });
    await page.goto(`${harness.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/v6/);

    const tabs = page.locator('[data-testid="v6-top"] .project-tab');
    await expect(tabs).toHaveCount(2);
    const before = await tabs.evaluateAll((nodes) => nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { x: Math.round(box.x), width: Math.round(box.width) };
    }));
    await page.locator(`[data-project-id="${second.projectId}"]`).click();
    await expect(page.locator(`[data-project-id="${second.projectId}"]`)).toHaveClass(/on/);
    const after = await tabs.evaluateAll((nodes) => nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { x: Math.round(box.x), width: Math.round(box.width) };
    }));
    expect(after).toEqual(before);

    // Each tab removes only itself; adding happens from the switcher's per-project +.
    await page.locator(`[data-testid="v6-project-tab-close"][data-close-project-id="${harness.project.projectId}"]`).click();
    await expect(tabs).toHaveCount(1);
    await expect(page.locator(`[data-project-id="${harness.project.projectId}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-project-id="${second.projectId}"]`)).toHaveClass(/on/);
    const secondName = second.projectPath.split('/').filter(Boolean).pop() ?? '';
    await expect(page.locator('[data-testid="v6-rail"]')).toContainText(secondName);

    // The removed tab stays removed after a reload; the user's navigation set is local.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(tabs).toHaveCount(1);
    await expect(page.locator(`[data-project-id="${harness.project.projectId}"]`)).toHaveCount(0);

    await page.locator('[data-testid="v6-other-projects"]').click();
    await expect(page.getByRole('dialog', { name: '切换项目' })).toBeVisible();
    await page.locator(`[data-testid="v6-add-project-to-nav"][data-add-project-id="${harness.project.projectId}"]`).click();
    await expect(tabs).toHaveCount(2);
    await expect(page.locator(`[data-project-id="${second.projectId}"]`)).toHaveClass(/on/);
    await page.locator('.dialog-backdrop').click({ position: { x: 1, y: 1 } });
    await expect(page.getByRole('dialog', { name: '切换项目' })).toHaveCount(0);

    // A reload must keep the remembered project and both tabs, not collapse to the active one.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(tabs).toHaveCount(2);
    await expect(page.locator(`[data-project-id="${second.projectId}"]`)).toHaveClass(/on/);

    // Closing the active tab opens a neighbor first; the last tab keeps its close control disabled.
    await page.locator(`[data-testid="v6-project-tab-close"][data-close-project-id="${second.projectId}"]`).click();
    await expect(tabs).toHaveCount(1);
    await expect(page.locator(`[data-project-id="${harness.project.projectId}"]`)).toHaveClass(/on/);
    await expect(page.locator(`[data-testid="v6-project-tab-close"][data-close-project-id="${harness.project.projectId}"]`)).toBeDisabled();
  } finally {
    await harness.close();
    rmSync(secondDir, { recursive: true, force: true });
  }
});

test('language switches the whole v6 shell without a reload', async ({ page }) => {
  const harness = await startHarness();
  try {
    await page.addInitScript(() => {
      localStorage.setItem('kaiming.locale', 'en');
    });
    if (harness.project === null) throw new Error('the language test needs a seeded project');
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="v6-rail"]')).toContainText('Chat');

    await page.locator('[data-testid="v6-settings-button"]').click();
    await page.locator('[data-testid="settings-tab-appearance"]').click();
    await page.locator('[data-testid="language-zh"]').click();
    await expect(page.locator('[data-testid="appearance"]')).toContainText('外观');
    await page.locator('[data-testid="settings-back"]').click();
    await expect(page.locator('[data-testid="v6-rail"]')).toContainText('对话');
    await page.locator('[data-testid="v6-settings-button"]').click();
    await page.locator('[data-testid="settings-tab-appearance"]').click();
    await page.locator('[data-testid="language-en"]').click();
    await page.locator('[data-testid="settings-back"]').click();
    await expect(page.locator('[data-testid="v6-rail"]')).toContainText('Chat');
    if (harness.project === null) throw new Error('the language test needs a seeded project');
    await page.goto(`${harness.baseUrl}/v6/project?tab=board&project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('Project');
    await expect(page.locator('[data-testid="v6-project-page"]')).toContainText('No backlog items yet');
  } finally {
    await harness.close();
  }
});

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
    await expect(page.locator('[data-testid="providers"]')).toContainText('服务商');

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
    const working = page.locator('[data-testid="v6-chief-working"]');
    await expect(working).toBeVisible();
    await expect(working.locator('.dots i')).toHaveCount(3);
    await expect(page.locator('.transcript')).toContainText('流式渲染', { timeout: 8000 });
    await expect(page.locator('.transcript')).toContainText('流式渲染测试通过：文本、标点和中文混排。', { timeout: 15_000 });
    await expect(working).toHaveCount(0, { timeout: 20_000 });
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

test('v6 keeps the running Task in the strip and the conversation', async ({ page }) => {
  test.setTimeout(45_000);
  const create = JSON.stringify({
    op: 'create',
    type: 'write',
    workKind: 'implement',
    requiresTest: true,
    goal: '实现 Chat 流体验',
    scope: 'kaiming/webapp/src/v6/chat',
    verificationProfile: 'focused',
    planMarkdown: '# Chat 流\n\n## 验收\n- 运行中的阶段和成员可见\n',
  });
  const dispatch = JSON.stringify({
    op: 'dispatch',
    waitTimeoutMs: 8_000,
    sessions: [{ roleId: 'developer', instructions: '实现 Chat 流体验', writeScope: ['kaiming/webapp/src/v6/chat/**'] }],
  });
  const harness = await startHarness({
    model: [
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: create }] },
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: JSON.stringify({ op: 'update', phase: 'develop', summary: '进入开发' }) }] },
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: dispatch }] },
      { kind: 'slow_text', text: 'member working', chunks: 20, delayMs: 300 },
    ],
  });
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('开始实现 Chat 流');
    await page.keyboard.press('Enter');

    const strip = page.locator('[data-testid="v6-task-strip"]');
    await expect(strip).toBeVisible({ timeout: 25_000 });
    const phases = strip.locator('[data-testid="v6-task-phases"]');
    await expect(phases).toContainText('开发', { timeout: 10_000 });
    await expect(phases.locator('.v6-phase.cur')).toHaveAttribute('data-phase', 'develop');
    await expect(phases.locator('.v6-phase.cur .v6-phase-dot')).toHaveCSS('animation-name', 'v6-breathe');
    await expect(page.locator('[data-testid="v6-chief-working"]')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(phases.locator('.v6-phase.cur .v6-phase-dot')).toHaveCSS('animation-name', 'none');
    await expect(page.locator('[data-testid="v6-chief-working"] .dots i').first()).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    const live = page.locator('[data-testid="v6-task-live"]');
    await expect(live).toBeVisible();
    const workingBox = await page.locator('[data-testid="v6-chief-working"]').boundingBox();
    const liveBox = await live.boundingBox();
    expect(workingBox).not.toBeNull();
    expect(liveBox).not.toBeNull();
    expect(workingBox?.y ?? 0).toBeLessThan(liveBox?.y ?? 0);
    await expect(live).toContainText('开发');
    await expect(live).toContainText('已结束');
    await expect(live.locator('[data-testid="v6-task-live-members"]')).toBeVisible({ timeout: 15_000 });
    const member = live.locator('[data-testid="v6-task-member-row"]').first();
    await expect(member).toContainText('开发');
    await expect(member).toContainText('运行中');
    await expect(member.locator('.state-live')).toHaveCSS('animation-name', 'v6-breathe');
    await member.click();
    const memberChat = page.locator('[data-testid="v6-member-chat"]');
    await expect(memberChat).toBeVisible({ timeout: 15_000 });
    await expect(memberChat).toContainText('只读');
    await expect(memberChat).toContainText('实现 Chat 流体验', { timeout: 20_000 });
    await page.screenshot({ path: test.info().outputPath('v6-member-chat.png') });
    await expect(memberChat).toContainText('开发');
    await page.locator('[data-testid="v6-member-chat-close"]').click();
    await expect(memberChat).toHaveCount(0);

    await page.locator('[data-testid="v6-task-open"]').first().click();
    await expect(page.locator('[data-testid="v6-task-ledger"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-task-status"]')).toContainText('进行中');
    await expect(page.locator('[data-testid="v6-task-ended"]')).toHaveCount(0);
    await page.locator('[data-testid="v6-task-ledger"] .member-open').first().click();
    await expect(memberChat).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-testid="v6-member-chat-close"]').click();
    await expect(memberChat).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: test.info().outputPath('v6-chat-live.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await page.screenshot({ path: test.info().outputPath('v6-chat-live-390.png') });
  } finally {
    await harness.close();
  }
});

test('v6 keeps a finished Task as a terminal card and ledger record', async ({ page }) => {
  const create = JSON.stringify({
    op: 'create',
    type: 'write',
    workKind: 'implement',
    verificationProfile: 'focused',
    requiresTest: true,
    goal: '实现 Chat 流体验并完成结算',
    scope: 'kaiming/webapp/src/v6/chat',
    planMarkdown: '# Chat 流\n\n## 验收\n- 终态仍可见\n',
  });
  const harness = await startHarness({
    model: [
      { kind: 'tool_calls', calls: [{ name: 'task', arguments: create }] },
      { kind: 'text', text: 'Task 已建立。' },
    ],
  });
  const terminal = {
    task: {
      taskId: 't-terminal',
      type: 'write',
      phase: 'settle',
      status: 'completed',
      revision: 2,
      goal: '实现 Chat 流体验并完成结算，确保终态不会被隐藏',
      scope: 'kaiming/webapp/src/v6/chat',
      nextStep: null,
      createdAt: new Date(Date.now() - 240_000).toISOString(),
      updatedAt: new Date(Date.now() - 10_000).toISOString(),
      requiresTest: true,
    },
    members: [
      {
        sessionId: 's-settle',
        roleId: 'settler',
        phase: 'settle',
        label: '收口交付',
        expectedKind: 'settlement',
        currentInputId: null,
        activity: 'idle',
        lastInputStatus: 'completed',
        executionStartedAt: new Date(Date.now() - 90_000).toISOString(),
        executionEndedAt: new Date(Date.now() - 30_000).toISOString(),
      },
    ],
    results: [
      { resultId: 'r-review-old', sessionId: 's-settle', kind: 'review', verdict: 'failed', summary: '首轮审核未通过' },
      { resultId: 'r-review', sessionId: 's-settle', kind: 'review', verdict: 'passed', summary: '复审通过' },
      { resultId: 'r-test-old', sessionId: 's-settle', kind: 'test', verdict: 'failed', summary: '首轮测试未通过' },
      { resultId: 'r-test', sessionId: 's-settle', kind: 'test', verdict: 'passed', summary: '测试通过' },
      { resultId: 'r-settle', sessionId: 's-settle', kind: 'settlement', verdict: 'passed', summary: '已结算' },
    ],
  };
  try {
    await boot(page, harness);
    await page.locator('[data-testid="composer"]').fill('建立 Task 后收口');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="v6-task-live"]')).toBeVisible({ timeout: 25_000 });

    await page.route('**/api/v1/rpc', async (route) => {
      const body = route.request().postData() ?? '';
      if (!body.includes('"task.get"')) {
        await route.continue();
        return;
      }
      const envelope = JSON.parse(body) as { requestId: string };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ requestId: envelope.requestId, result: terminal }),
      });
    });

    const live = page.locator('[data-testid="v6-task-live"]');
    await expect(live.locator('[data-testid="v6-task-ended"]')).toBeVisible({ timeout: 12_000 });
    await expect(page.locator('[data-testid="v6-task-strip"]')).toHaveCount(0);
    await expect(live).toContainText('Task 已完成');
    await expect(live).toContainText('右侧账本保留为记录');
    await expect(live).toContainText('审核通过');
    if (!(await page.locator('[data-testid="v6-task-ledger"]').isVisible())) {
      await page.locator('[data-testid="v6-ledger-button"]').click();
    }
    await expect(page.locator('[data-testid="v6-task-ledger"]')).toBeVisible();
    await expect(page.locator('[data-testid="v6-task-status"]')).toContainText('已完成');
    await expect(page.locator('[data-testid="v6-task-ledger"] [data-testid="v6-task-ended"]')).toContainText('账本保留为记录');
    await page.screenshot({ path: test.info().outputPath('v6-chat-terminal.png') });
  } finally {
    await harness.close();
  }
});

test('v6 session rows return to chat and mark the active project/menu', async ({ page }) => {
  const harness = await startHarness();
  try {
    await boot(page, harness);
    const rail = page.locator('[data-testid="v6-rail"]');
    const projectLink = rail.getByRole('link', { name: '项目', exact: true });
    await projectLink.click();
    await expect(page.locator('[data-testid="v6-project-page"]')).toBeVisible({ timeout: 15_000 });
    await expect(projectLink).toHaveClass(/on/);
    await expect(projectLink).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(projectLink).toHaveCSS('outline-style', 'solid');
    await page.screenshot({ path: test.info().outputPath('v6-navigation-active.png') });

    const session = page.locator('[data-testid="session-row"]').first();
    await expect(session).toBeVisible();
    await session.click();
    await expect(page.locator('[data-testid="v6-chat"]')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/v6\?project=/);

    const chatLink = rail.getByRole('link', { name: '对话', exact: true });
    await expect(chatLink).toHaveClass(/on/);
    await expect(chatLink).toHaveAttribute('aria-current', 'page');
    await expect(session).toHaveClass(/on/);
    await expect(session).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.project-tab.on')).toHaveAttribute('aria-current', 'page');
    await page.locator('[data-testid="v6-new-session"]').click();
    const rows = page.locator('[data-testid="session-row"]');
    await expect(rows).toHaveCount(2, { timeout: 15_000 });
    const targetIndex = await rows.evaluateAll((nodes) => nodes.findIndex((node) => !node.classList.contains('on')));
    const target = rows.nth(targetIndex < 0 ? 0 : targetIndex);
    await target.click();
    await expect(target).toHaveClass(/on/);
    await expect(target).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-testid="v6-chat"]')).toBeVisible();
  } finally {
    await harness.close();
  }
});
