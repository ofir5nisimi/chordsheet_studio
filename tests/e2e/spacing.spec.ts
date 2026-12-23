import type { Page } from '@playwright/test';
import { addChord, centerX, chord, expect, letters, line, openSong, test } from './app';

const WORDS = { rtl: 'מי רופא לשבורי לב', ltr: 'Who heals the broken' };
const SPACING = 'ריווח האותיות בשורה';

/** Middle of each letter itself, without the space the browser adds on its right. */
const middles = async (app: Page, i: number) => {
  const gap = await line(app, i).evaluate((el) => parseFloat(getComputedStyle(el).letterSpacing) || 0);
  return (await letters(line(app, i))).map((l) => ({ ...l, x: l.x - gap / 2, right: l.right - gap }));
};
const openSpacing = async (app: Page, i: number) => {
  const first = (await letters(line(app, i)))[2];
  await app.mouse.move(first.x, first.y);
  await app.getByRole('button', { name: SPACING }).click();
};

for (const dir of ['rtl', 'ltr'] as const) {
  test(`spacing opens the letters evenly and every chord stays on its letter (${dir})`, async ({ app }) => {
    await openSong(app, { settings: { dir, columns: 1 }, lines: [WORDS[dir], { text: WORDS[dir], chords: [{ at: 0, symbol: 'Am' }, { at: 5, symbol: 'G' }, { at: 12, symbol: 'C' }] }, WORDS[dir]] });
    const other = await letters(line(app, 0));
    const start = await middles(app, 1);
    await openSpacing(app, 1);
    for (let n = 1; n <= 8; n++) {
      await app.getByRole('button', { name: 'ריווח גדול יותר' }).click();
      const now = await middles(app, 1);
      for (const [c, at] of [0, 5, 12].entries()) expect(Math.abs((await centerX(chord(app, c))) - now[at].x)).toBeLessThan(0.6);
      // The line still starts at the margin, and every letter moved by the same step.
      expect(now[0].x).toBeCloseTo(start[0].x, 1);
      const step = n * 0.05 * 14;
      now.forEach((l, i) => expect(Math.abs(Math.abs(l.x - start[i].x) - i * step)).toBeLessThan(0.3));
    }
    expect(await line(app, 1).textContent()).toBe(WORDS[dir]);
    expect(await letters(line(app, 0))).toEqual(other);
    // All steps are one undo.
    await app.keyboard.press('Escape');
    await app.getByRole('button', { name: 'ביטול', exact: true }).click();
    expect((await middles(app, 1))[5].x).toBeCloseTo(start[5].x, 1);
  });

  test(`chords land exactly where clicked on a spaced line (${dir})`, async ({ app }) => {
    await openSong(app, { settings: { dir, columns: 1 }, lines: [{ text: WORDS[dir], spacing: 0.4 }] });
    await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
    const all = await middles(app, 0);
    const end = dir === 'rtl' ? Math.min(...all.map((l) => l.left)) - 120 : Math.max(...all.map((l) => l.right)) + 120;
    for (const [n, x] of [all[0].x, all[4].x + 3, all[8].x, all[11].x - 4, all[14].x, end].map(Math.round).entries()) {
      await addChord(app, x, all[0].y, 'F#m7');
      const got = await Promise.all(Array.from({ length: n + 1 }, (_, i) => centerX(chord(app, i))));
      expect(got.length).toBe(n + 1);
      expect(Math.min(...got.map((g) => Math.abs(g - x)))).toBeLessThan(0.6);
    }
  });
}

test('slider, wheel and reset, saved after a refresh', async ({ app }) => {
  await openSong(app, { lines: [WORDS.rtl, 'סוף'] });
  await openSpacing(app, 0);
  const slider = app.getByRole('slider', { name: SPACING });
  await slider.fill('0.5');
  await expect(slider).toHaveValue('0.5');
  await slider.hover();
  await app.mouse.wheel(0, -100);
  await expect(slider).toHaveValue('0.55');
  await app.mouse.wheel(0, 100);
  await app.mouse.wheel(0, 100);
  await expect(slider).toHaveValue('0.45');
  await app.reload();
  expect(await line(app, 0).evaluate((e) => parseFloat(getComputedStyle(e).letterSpacing))).toBeCloseTo(6.3, 1);
  await openSpacing(app, 0);
  await app.getByRole('button', { name: 'בלי ריווח' }).click();
  expect(await line(app, 0).evaluate((e) => getComputedStyle(e).letterSpacing)).toBe('normal');
});

test('spacing goes along when a line is split and when a section is duplicated', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'בית 1', kind: 'section' }, { text: 'אבג דהו', spacing: 0.3, chords: [{ at: 1, symbol: 'Am' }] }] });
  await app.getByRole('button', { name: 'שכפול החלק' }).click();
  await app.keyboard.type('חדש כאן');
  await app.keyboard.press('ArrowRight');
  await app.waitForTimeout(60);
  await app.keyboard.press('Enter');
  const spacing = await app.locator('.block.line').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.letterSpacing));
  expect(spacing).toEqual(['', '0.3em', '', '0.3em', '0.3em']);
});
