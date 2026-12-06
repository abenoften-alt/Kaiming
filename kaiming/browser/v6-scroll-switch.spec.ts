import { test, expect, type Page } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';
import type { StubReply } from '../spikes/harness/pi-env.ts';

const longAnswer: StubReply = {
  kind: 'text',
  text: Array.from({ length: 80 }, (_, index) => `会话历史第 ${String(index)} 行，用来让滚动位置有足够高度。`).join('\n\n'),
};
const ask: StubReply = {
  kind: 'tool_calls',
  calls: [{
    name: 'question',
    arguments: JSON.stringify({
      method: 'select',
      title: '切换后的问题卡',
      message: '这个问题会改变底部面板高度；切换会话时不应因此释放尾部跟随。',
      options: ['继续', '暂停'],
    }),
  }],
};

async function boot(page: Page, harness: Harness): Promise<void> {
  if (harness.project === null) throw new Error('the switch test needs a project');
  await page.addInitScript((seed: { path: string; id: string }) => {
    sessionStorage.setItem('kaiming.projectPath', seed.path);
    sessionStorage.setItem('kaiming.sessionId', seed.id);
    localStorage.setItem('kaiming.locale', 'zh-CN');
  }, { path: harness.project.projectPath, id: harness.project.sessionId });
  await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
  await loginThroughUi(page, harness.accessPassword);
  await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 20_000 });
}

test('switching to a running session with a question stays at the tail', async ({ page }) => {
  test.setTimeout(90_000);
  const harness = await startHarness({ model: [longAnswer, longAnswer, ask] });
  try {
    await boot(page, harness);
    const composer = page.locator('[data-testid="composer"]');
    const transcript = page.locator('.chat-main .transcript');

    await composer.fill('A history');
    await composer.press('Enter');
    await expect(transcript).toContainText('会话历史第 79 行', { timeout: 20_000 });

    await page.locator('[data-testid="v6-new-session"]').click();
    const rows = page.locator('[data-testid="session-row"]');
    await expect(rows).toHaveCount(2);
    const first = rows.filter({ hasText: 'A history' });
    await expect(first).toHaveCount(1);
    await composer.fill('B history');
    await composer.press('Enter');
    await expect(transcript).toContainText('会话历史第 79 行', { timeout: 20_000 });
    await composer.fill('B question');
    await composer.press('Enter');
    await expect(page.locator('[data-testid="question-panel"]')).toBeVisible({ timeout: 20_000 });

    const activeIndex = await rows.evaluateAll((nodes) => nodes.findIndex((node) => node.getAttribute('aria-current') === 'true'));
    await rows.nth(activeIndex).evaluate((node) => { node.setAttribute('data-debug-target', 'b'); });
    const target = page.locator('[data-debug-target="b"]');

    await first.click({ force: true });
    await page.waitForTimeout(600);
    await expect(page.locator('[data-testid="question-panel"]')).toHaveCount(0);

    // The bug is transient: the pill can flash during the switch and be gone by the time the panel
    // settles, so sample from before the click and assert every frame, not only the final state.
    await page.evaluate(() => {
      const w = window as unknown as { __trace: Array<{ gap: number; pill: number }>; __stop: boolean };
      w.__trace = [];
      w.__stop = false;
      const tick = (): void => {
        if (w.__stop) return;
        const element = document.querySelector('.chat-main .transcript');
        if (element !== null) {
          w.__trace.push({
            gap: Math.round(element.scrollHeight - element.scrollTop - element.clientHeight),
            pill: document.querySelectorAll('.chat-main .scroll-latest').length,
          });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await target.click({ force: true });
    await expect(page.locator('[data-testid="question-panel"]')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2_000);
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __trace: Array<{ gap: number; pill: number }>; __stop: boolean };
      w.__stop = true;
      return w.__trace;
    });
    expect(frames.length).toBeGreaterThan(30);
    expect(frames.filter((frame) => frame.pill > 0 || frame.gap > 1)).toEqual([]);

    // Negative control: an intentional upward scroll must still release follow and offer the pill.
    const box = await transcript.boundingBox();
    await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 120);
    await page.mouse.wheel(0, -120);
    const pill = page.locator('.chat-main .scroll-latest');
    await expect(pill).toBeVisible();
    await pill.click();
    await expect(pill).toBeHidden();
    await expect.poll(async () => transcript.evaluate((element) => Math.round(element.scrollHeight - element.scrollTop - element.clientHeight)), { timeout: 5_000 }).toBeLessThanOrEqual(1);
  } finally {
    // The question leaves the input running; stop it so the harness can close its worker.
    const stop = page.locator('[data-testid="composer-stop"]');
    await stop.click({ timeout: 5_000 }).catch(() => undefined);
    await harness.close();
  }
});
