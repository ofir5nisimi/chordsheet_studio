import type { Page } from '@playwright/test';
import { centerX, chord, expect, letters, line, openSong, test } from './app';

const SONG = { title: 'שיר', artist: 'זמר', settings: { columns: 2 }, lines: Array.from({ length: 60 }, (_, i) => ({ text: `הלילה יורד על העיר ${i}`, chords: [{ at: 0, symbol: 'Am' }, { at: 7, symbol: 'G' }] })) };

for (const [name, viewport, phone] of [['computer', { width: 1480, height: 900 }, false], ['phone', { width: 390, height: 664 }, true], ['small phone', { width: 320, height: 500 }, true]] as const) {
  test.describe(name, () => {
    test.use({ viewport, isMobile: phone, hasTouch: phone });
    const top = (app: Page) => app.evaluate((p) => (p ? document.scrollingElement! : document.querySelector('.stage')!).scrollTop, phone);
    const tapSong = (app: Page) => (phone ? app.touchscreen.tap(160, 200) : app.mouse.click(700, 300));

    test('the song alone in large letters, rolling at the chosen speed', async ({ app }) => {
      await openSong(app, SONG);
      const small = (await letters(line(app, 0)))[0];
      await app.getByRole('button', { name: 'נגינה' }).click();
      await expect(app.locator('.topbar')).toBeHidden();
      await expect(app.locator('.toast').filter({ visible: true })).toHaveCount(0);
      await expect(app.locator('.section-tools, .line-tools, .selected-row').filter({ visible: true })).toHaveCount(0);
      const large = await letters(line(app, 0));
      expect(large[0].right - large[0].left).toBeGreaterThan((small.right - small.left) * 1.2);
      expect(Math.abs((await centerX(chord(app, 1))) - large[7].x)).toBeLessThan(0.7);
      expect(await app.evaluate(() => document.querySelector('.stage')!.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

      // The song starts at the top, and the buttons are whole and do not cover each other.
      expect((await app.locator('.block.title').boundingBox())!.y).toBeLessThan(40);
      const buttons = await app.locator('.player button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect).sort((a, b) => a.left - b.left));
      expect(buttons[0].left).toBeGreaterThanOrEqual(0);
      expect(buttons.at(-1)!.right).toBeLessThanOrEqual(viewport.width);
      buttons.slice(1).forEach((b, i) => expect(b.left).toBeGreaterThanOrEqual(buttons[i].right - 0.5));

      // Standing still until it is started.
      await app.waitForTimeout(200);
      expect(await top(app)).toBe(0);
      const player = app.getByRole('toolbar', { name: 'נגינה' });
      for (let i = 0; i < 5; i++) await player.getByRole('button', { name: 'מהר יותר' }).click();
      await player.getByRole('button', { name: 'התחלת הגלילה' }).click();
      const size = phone ? 20 : 28;
      const pace = await app.evaluate(async (p) => {
        const el = p ? document.scrollingElement! : document.querySelector('.stage')!;
        await new Promise((r) => setTimeout(r, 300));
        const [from, at] = [el.scrollTop, performance.now()];
        await new Promise((r) => setTimeout(r, 1500));
        return ((el.scrollTop - from) / (performance.now() - at)) * 1000;
      }, phone);
      expect(pace).toBeGreaterThan(size * 0.85);
      expect(pace).toBeLessThan(size * 1.15);

      // The controls leave the song free, and a tap anywhere stops it and brings them back.
      await expect(player).toHaveAttribute('data-hidden', 'true');
      await tapSong(app);
      await expect(player).toHaveAttribute('data-hidden', 'false');
      const stopped = await top(app);
      await app.waitForTimeout(250);
      expect(await top(app)).toBe(stopped);

      await player.getByRole('button', { name: 'יציאה מהנגינה' }).click();
      await expect(app.locator('.topbar')).toBeVisible();
      await expect(player).toHaveCount(0);
      expect(await top(app)).toBe(0);
      // The song keeps its speed, and there is nothing to undo.
      await expect(app.getByRole('button', { name: 'ביטול', exact: true })).toBeDisabled();
      await app.waitForTimeout(500);
      await app.reload();
      await app.getByRole('button', { name: 'נגינה' }).click();
      await expect(app.getByRole('group', { name: 'מהירות' }).locator('.value')).toHaveText('10');
    });

    test('goes on from where the song was scrolled to, and stops at the end', async ({ app }) => {
      await openSong(app, SONG);
      await app.getByRole('button', { name: 'נגינה' }).click();
      await app.getByRole('button', { name: 'התחלת הגלילה' }).click();
      await app.evaluate((p) => ((p ? document.scrollingElement! : document.querySelector('.stage')!).scrollTop = 1000), phone);
      await app.waitForTimeout(400);
      const now = await top(app);
      expect(now).toBeGreaterThan(1001);
      expect(now).toBeLessThan(1040);
      await app.evaluate((p) => ((p ? document.scrollingElement! : document.querySelector('.stage')!).scrollTop = 1e6), phone);
      await expect(app.getByRole('button', { name: 'התחלת הגלילה' })).toBeVisible();
      // The last line is well above the bottom of the screen.
      expect((await line(app, 59).boundingBox())!.y).toBeLessThan(viewport.height * 0.7);
    });
  });
}

test('keyboard: space rolls, plus and minus change the speed, letters do not change the song, Escape leaves', async ({ app }) => {
  await openSong(app, SONG);
  await line(app, 2).click();
  await app.getByRole('button', { name: 'נגינה' }).click();
  await app.keyboard.type('abc');
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'עצירת הגלילה' })).toBeVisible();
  await app.keyboard.press('+');
  await app.keyboard.press('+');
  await app.keyboard.press('-');
  await expect(app.getByRole('group', { name: 'מהירות' }).locator('.value')).toHaveText('6');
  await expect(line(app, 2)).toHaveText(SONG.lines[2].text);
  await app.keyboard.press('Escape');
  await expect(app.locator('.topbar')).toBeVisible();
  await line(app, 2).click();
  await app.keyboard.press('End');
  await app.keyboard.type('!');
  await expect(line(app, 2)).toHaveText(SONG.lines[2].text + '!');
});
