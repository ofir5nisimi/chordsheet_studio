import type { Page } from '@playwright/test';
import { centerX, chord, expect, letters, line, openSong, test } from './app';

const COPY = 'העתקת האקורדים של השורה';
const PASTE = 'הדבקת האקורדים על השורה';
const names = (app: Page, i: number) => line(app, i).locator('[data-chord]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.chord));
const use = async (app: Page, i: number, button: string) => {
  const box = (await line(app, i).boundingBox())!;
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await app.getByRole('button', { name: button }).click();
};

for (const dir of ['rtl', 'ltr'] as const) {
  test(`copy the chords of one line to a line with words, an empty line, and one that has chords (${dir})`, async ({ app }) => {
    const words = dir === 'rtl' ? ['אוויר הרים צלול כיין', 'מילים אחרות', 'עוד שורה עם אקורדים'] : ['Mountain air as clear as wine', 'Other words', 'One more line with chords'];
    await openSong(app, { settings: { dir }, lines: [{ text: words[0], chords: [{ at: 1, symbol: 'Am' }, { at: 9, symbol: 'F♯m7' }, { at: 18, symbol: 'E7' }] }, words[1], '', { text: words[2], chords: [{ at: 4, symbol: 'C' }] }] });
    const original = await Promise.all([0, 1, 2].map((i) => centerX(chord(app, i))));
    await use(app, 0, COPY);
    for (const [n, i] of [1, 2, 3].entries()) {
      await use(app, i, PASTE);
      expect(await names(app, i)).toEqual(['Am', 'F♯m7', 'E7']);
      for (let c = 0; c < 3; c++) expect(Math.abs((await centerX(chord(app, (n + 1) * 3 + c))) - original[c])).toBeLessThan(0.6);
    }
    expect((await app.locator('.block.line').allTextContents()).map((s) => s.trimEnd())).toEqual([words[0], words[1], '', words[2]]);
    // One undo takes back one paste.
    await app.getByRole('button', { name: 'ביטול', exact: true }).click();
    expect(await names(app, 3)).toEqual(['C']);
    expect(await names(app, 2)).toEqual(['Am', 'F♯m7', 'E7']);
  });
}

test('pasted chords can be dragged to their words without touching the line they came from', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'אוויר הרים צלול כיין', chords: [{ at: 1, symbol: 'Am' }, { at: 12, symbol: 'Dm' }] }, 'מילים שונות לגמרי'] });
  await use(app, 0, COPY);
  await use(app, 1, PASTE);
  const before = await centerX(chord(app, 0));
  const from = (await chord(app, 3).boundingBox())!;
  const target = (await letters(line(app, 1)))[6];
  const grab = { x: Math.round(from.x + from.width / 2), y: from.y + from.height / 2 };
  const x = await centerX(chord(app, 3));
  await app.mouse.move(grab.x, grab.y);
  await app.mouse.down();
  await app.mouse.move(Math.round(target.x), grab.y, { steps: 5 });
  await app.mouse.up();
  expect(Math.abs((await centerX(app.locator('.chord-label', { hasText: 'Dm' }).nth(1))) - (x + Math.round(target.x) - grab.x))).toBeLessThan(0.7);
  expect(await centerX(chord(app, 0))).toBeCloseTo(before, 1);
});

test('a long line that wraps gives all its chords', async ({ app }) => {
  const long = 'אוויר הרים צלול כיין וריח אורנים נישא ברוח הערביים עם קול פעמונים';
  await openSong(app, { lines: [{ text: long, chords: [{ at: 2, symbol: 'Am' }, { at: 60, symbol: 'G' }] }, long, 'קצר'] });
  await use(app, 0, COPY);
  await use(app, 1, PASTE);
  for (const c of [0, 1]) expect(Math.abs((await centerX(chord(app, c))) - (await centerX(chord(app, c + 2))))).toBeLessThan(0.6);
  await use(app, 2, PASTE);
  expect(await names(app, 2)).toEqual(['Am', 'G']);
});

test('chords and whole sections can be pasted into another song', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'בית', kind: 'section' }, { text: 'אוויר הרים', chords: [{ at: 1, symbol: 'Am' }] }] });
  await use(app, 1, COPY);
  await app.getByRole('button', { name: 'פעולות על בית' }).click();
  await app.getByRole('menuitem', { name: 'העתקת החלק' }).click();
  await openSong(app, { title: 'אחר', lines: ['שיר אחר', '', { text: 'גשר', kind: 'section' }] });
  await use(app, 0, PASTE);
  expect(await names(app, 0)).toEqual(['Am']);
  await app.getByRole('button', { name: 'פעולות על גשר' }).click();
  await app.getByRole('menuitem', { name: 'הדבקת החלק כאן' }).click();
  await expect(line(app, 3)).toHaveText('אוויר הרים');
  expect(await names(app, 3)).toEqual(['Am']);
});
