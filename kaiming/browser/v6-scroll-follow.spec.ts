import { test, expect } from '@playwright/test';
import { loginThroughUi, startHarness, type Harness } from './harness.ts';
import type { StubReply } from '../spikes/harness/pi-env.ts';

const longReply: StubReply = {
  kind: 'slow_text',
  text: Array.from({ length: 120 }, (_, i) => `第 ${String(i)} 行：主管正在快速输出，用来观察 V6 尾部跟随。`).join('\n\n'),
  chunks: 1600,
  delayMs: 15,
};

test('the V6 chat follows streaming growth without leaving the tail', async ({ page }) => {
  const harness: Harness = await startHarness({ model: [longReply] });
  try {
    if (harness.project === null) throw new Error('the scroll test needs a project');
    await page.addInitScript((seed: { path: string; id: string }) => {
      sessionStorage.setItem('kaiming.projectPath', seed.path);
      sessionStorage.setItem('kaiming.sessionId', seed.id);
      localStorage.setItem('kaiming.locale', 'zh-CN');
    }, { path: harness.project.projectPath, id: harness.project.sessionId });
    await page.goto(`${harness.baseUrl}/v6?project=${encodeURIComponent(harness.project.projectId)}`, { waitUntil: 'domcontentloaded' });
    await loginThroughUi(page, harness.accessPassword);
    await expect(page.locator('[data-testid="v6-top"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="composer"]')).toBeVisible({ timeout: 20_000 });

    const tx = page.locator('.chat-main .transcript');
    await expect(tx).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { __v6Gaps: number[]; __v6Heights: number[] };
      w.__v6Gaps = [];
      w.__v6Heights = [];
      const tick = (): void => {
        const element = document.querySelector('.chat-main .transcript');
        if (element !== null) {
          w.__v6Heights.push(element.scrollHeight);
          w.__v6Gaps.push(Math.round(element.scrollHeight - element.scrollTop - element.clientHeight));
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await page.locator('[data-testid="composer"]').fill('写一段长的');
    await page.locator('[data-testid="composer"]').press('Enter');
    await expect
      .poll(async () => tx.evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 30_000 })
      .toBeGreaterThan(1200);

    const behind = await page.evaluate(() => {
      const w = window as unknown as { __v6Gaps: number[]; __v6Heights: number[] };
      const gaps: number[] = [];
      for (let index = 1; index < w.__v6Gaps.length; index += 1) {
        const growth = (w.__v6Heights[index] ?? 0) - (w.__v6Heights[index - 1] ?? 0);
        if (growth > 0 && (w.__v6Gaps[index] ?? 0) > 0) gaps.push(w.__v6Gaps[index] ?? 0);
      }
      return gaps;
    });
    expect(behind).toEqual([]);

    // The reader leaves the tail mid-stream: follow releases, and the explicit return works.
    const box = await tx.boundingBox();
    await page.mouse.move((box?.x ?? 0) + 300, (box?.y ?? 0) + 200);
    await page.mouse.wheel(0, -24);
    const pill = page.locator('.scroll-latest');
    await expect(pill).toBeVisible();
    const held = await tx.evaluate((element) => Math.round(element.scrollHeight - element.scrollTop - element.clientHeight));
    await page.waitForTimeout(700);
    const later = await tx.evaluate((element) => Math.round(element.scrollHeight - element.scrollTop - element.clientHeight));
    expect(later).toBeGreaterThan(held);
    await pill.click();
    await expect(pill).toBeHidden();
    await expect.poll(async () => tx.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight), { timeout: 5_000 }).toBeLessThan(4);
  } finally {
    await harness.close();
  }
});
