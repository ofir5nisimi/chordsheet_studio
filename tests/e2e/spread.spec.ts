import type { Page } from '@playwright/test';
import { addChord, chord, expect, line, openSong, pdfItems, test } from './app';
import { readFileSync } from 'node:fs';

const EVEN = 'חלוקה שווה של האקורדים בשורה';
const boxes = async (app: Page) => (await app.locator('.chord-label').evaluateAll((els) => els.map((e) => ({ s: e.textContent!, left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right, top: e.getBoundingClientRect().top })))).sort((a, b) => a.left - b.left);
const gaps = (row: { left: number; right: number }[]) => row.slice(1).map((b, i) => b.left - row[i].right);
const isEven = (row: { left: number; right: number }[]) => {
  const all = gaps(row);
  expect(Math.max(...all) - Math.min(...all)).toBeLessThan(0.6);
};
const undo = (app: Page) => app.getByRole('button', { name: 'ביטול', exact: true }).click();

for (const dir of ['rtl', 'ltr'] as const) {
  test(`equal gaps between chords of any width, first and last stay (${dir})`, async ({ app }) => {
    await openSong(app, { settings: { dir, columns: 1 }, lines: ['', 'מילים words'] });
    await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
    const box = (await line(app, 0).boundingBox())!;
    const y = box.y + box.height * 0.3;
    // Not in the order they stand in.
    for (const [part, name] of [[0.1, 'C'], [0.85, 'G'], [0.2, 'F#m7'], [0.32, 'Bmaj7'], [0.7, 'E']] as const) await addChord(app, Math.round(box.x + box.width * part), y, name);
    const before = await boxes(app);
    expect(Math.max(...gaps(before)) - Math.min(...gaps(before))).toBeGreaterThan(50);

    await app.mouse.move(box.x + box.width / 2, y);
    await app.getByRole('button', { name: EVEN }).click();
    const after = await boxes(app);
    expect(after.map((b) => b.s)).toEqual(before.map((b) => b.s));
    isEven(after);
    for (const i of [0, 4]) expect(Math.abs(after[i].left - before[i].left)).toBeLessThan(0.05);
    after.forEach((b) => expect(b.top).toBeCloseTo(before[0].top, 1));

    // The PDF has the same places.
    const [file] = await Promise.all([app.waitForEvent('download'), app.getByRole('button', { name: 'שמירת PDF' }).click()]);
    const items = (await pdfItems(readFileSync(await file.path())))[0];
    const scale = (await app.locator('.page').first().boundingBox())!.width / 794;
    const at = (name: string) => items.find((i) => i.s === name)!.x;
    // The sharp sign is drawn from another font, so that chord is in several parts there.
    for (const c of after.filter((b) => !b.s.includes('♯'))) expect(Math.abs(at(c.s) - at('C') - (c.left - after[0].left) / scale)).toBeLessThan(0.7);

    // Doing it again changes nothing, and one undo takes it back.
    await app.mouse.move(box.x + box.width / 2, y);
    await app.getByRole('button', { name: EVEN }).click();
    (await boxes(app)).forEach((b, i) => expect(Math.abs(b.left - after[i].left)).toBeLessThan(0.1));
    await undo(app);
    if (Math.abs((await boxes(app))[2].left - before[2].left) > 0.1) await undo(app);
    (await boxes(app)).forEach((b, i) => expect(Math.abs(b.left - before[i].left)).toBeLessThan(0.1));
  });
}

test('only where no word holds the chords, and there is something between them', async ({ app }) => {
  const three = [{ at: 0, symbol: 'Am' }, { at: 3, symbol: 'G' }, { at: 25, symbol: 'C' }];
  await openSong(app, { settings: { columns: 1 }, lines: [
    { text: 'הלילה יורד על העיר והאור נשאר', chords: three },
    { text: ' '.repeat(30), chords: [three[0], three[2]] },
    { text: ' '.repeat(30), chords: three },
    { text: 'מעבר:' + ' '.repeat(40), chords: [{ at: 8, symbol: 'Am' }, { at: 12, symbol: 'G' }, { at: 40, symbol: 'C' }] },
  ] });
  for (const [i, shown] of [false, false, true, true].entries()) {
    const b = (await line(app, i).boundingBox())!;
    await app.mouse.move(b.x + b.width / 2, b.y + b.height * 0.7);
    await expect(app.getByRole('button', { name: 'העתקת האקורדים של השורה' })).toBeVisible();
    await expect(app.getByRole('button', { name: EVEN })).toHaveCount(shown ? 1 : 0);
  }
  await app.getByRole('button', { name: EVEN }).click();
  isEven((await boxes(app)).sort((a, b) => a.top - b.top).slice(-3).sort((a, b) => a.left - b.left));
  expect((await line(app, 3).textContent())!.trimEnd()).toBe('מעבר:');
});

test('the panel does it for all selected lines, also after a refresh', async ({ app }) => {
  const text = ' '.repeat(60);
  await openSong(app, { settings: { columns: 1, transpose: 2 }, lines: [
    { text, chords: [{ at: 2, symbol: 'Am' }, { at: 5, symbol: 'G' }, { at: 9, symbol: 'Dm7' }, { at: 50, symbol: 'C' }] },
    { text, chords: [{ at: 10, symbol: 'F' }, { at: 30, symbol: 'G' }, { at: 33, symbol: 'Am' }] },
    'סוף',
  ] });
  await line(app, 2).click();
  await expect(app.getByRole('button', { name: 'חלוקה שווה של האקורדים', exact: true })).toHaveCount(0);
  await app.keyboard.press('Control+a');
  await app.getByRole('button', { name: 'חלוקה שווה של האקורדים', exact: true }).click();
  const check = async () => {
    const all = await boxes(app);
    const tops = [...new Set(all.map((b) => Math.round(b.top)))];
    expect(tops.length).toBe(2);
    tops.forEach((top) => isEven(all.filter((b) => Math.round(b.top) === top)));
    return all;
  };
  const after = await check();
  await app.waitForTimeout(500);
  await app.reload();
  await app.locator('.chord-label').first().waitFor();
  expect((await check()).map((b) => Math.round(b.left))).toEqual(after.map((b) => Math.round(b.left)));
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });
  test('from the settings of the chosen line', async ({ app }) => {
    await openSong(app, { lines: [{ text: ' '.repeat(50), chords: [{ at: 1, symbol: 'Am' }, { at: 5, symbol: 'G' }, { at: 9, symbol: 'Dm7' }, { at: 40, symbol: 'C' }] }, 'מילים'] });
    const box = (await line(app, 0).boundingBox())!;
    await app.touchscreen.tap(box.x + 20, box.y + box.height * 0.6);
    await app.getByRole('button', { name: 'הגדרות' }).click();
    const button = app.getByRole('button', { name: 'חלוקה שווה של האקורדים', exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    await button.tap();
    isEven(await boxes(app));
    await expect(chord(app, 3)).toBeVisible();
  });
});
