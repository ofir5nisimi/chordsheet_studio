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

const top = async (app: Page, i: number) => (await line(app, i).boundingBox())!.y;

test('chords pasted on an empty line take one row, with no gap for words under them', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'אוויר הרים צלול כיין', chords: [{ at: 1, symbol: 'Am' }, { at: 12, symbol: 'Dm' }] }, '', 'שורה אחרי'] });
  const count = await app.locator('.block.line').count();
  const before = await top(app, 2);
  await use(app, 0, COPY);
  await use(app, 1, PASTE);
  await expect(app.locator('.block.line')).toHaveCount(count);
  expect(Math.abs((await top(app, 2)) - before)).toBeLessThan(0.1);
});

test('writing words under pasted chords opens a row for them and leaves the chords in place', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'אוויר הרים צלול כיין', chords: [{ at: 1, symbol: 'Am' }, { at: 12, symbol: 'Dm' }, { at: 19, symbol: 'E' }] }, '', 'שורה אחרי'] });
  await use(app, 0, COPY);
  await use(app, 1, PASTE);
  const original = await Promise.all([0, 1, 2].map((i) => centerX(chord(app, i))));
  const before = await top(app, 2);
  const row = (await line(app, 1).boundingBox())!;
  // Clicking anywhere on the row starts at its beginning.
  await app.mouse.click(row.x + 60, row.y + row.height / 2);
  for (const letter of 'שלום לך עולם יפה מאוד') {
    await app.keyboard.type(letter);
    for (const c of [0, 1, 2]) expect(Math.abs((await centerX(chord(app, c + 3))) - original[c])).toBeLessThan(0.6);
  }
  expect((await line(app, 1).textContent())!.trimEnd()).toBe('שלום לך עולם יפה מאוד');
  expect(await top(app, 2)).toBeGreaterThan(before + 8);
});

test('Enter and arrows treat the space under far chords as the end of the line', async ({ app }) => {
  await openSong(app, { lines: ['שלום', 'סוף'] });
  await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
  const l = await letters(line(app, 0));
  await app.mouse.click(Math.round(l[3].left - 90), l[3].y);
  await app.locator('.picker input').fill('G');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'מילים', exact: true }).click();
  await line(app, 0).click({ position: { x: 5, y: 22 } });
  await app.waitForTimeout(60);
  await app.keyboard.press('ArrowLeft');
  await app.waitForTimeout(60);
  await app.keyboard.type('א');
  await expect(line(app, 1)).toHaveText('אסוף');
  await line(app, 0).click({ position: { x: 5, y: 22 } });
  await app.waitForTimeout(60);
  await app.keyboard.press('Enter');
  await app.keyboard.type('חדש');
  expect((await app.locator('.block.line').allTextContents()).map((s) => s.trimEnd())).toEqual(['שלום', 'חדש', 'אסוף']);
  expect(await names(app, 0)).toEqual(['G']);
});

const wordsTop = (app: Page) => app.locator('.block.line').evaluateAll((els) => els.filter((e) => e.textContent!.trim()).map((e) => {
  const range = document.createRange();
  range.selectNodeContents(e);
  return range.getBoundingClientRect().top;
}));

test('adding chords to a line with an empty line above it moves no words', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'בית', kind: 'section' }, '', 'מי יודע כל כאב?', '', 'מי רופא לשבורי לב?', '', 'יוצר אור וחושך', '', 'מי יושב על כיסא דין?', 'מתכסה ברחמים'] });
  await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
  const before = await wordsTop(app);
  // Once on the word itself and once in the space above it.
  for (const [n, [i, up]] of [[2, 0], [4, 14], [6, 0], [8, 14]].entries()) {
    const l = (await letters(line(app, i)))[3];
    await app.mouse.click(Math.round(l.x), l.y - up);
    await app.locator('.picker input').fill('Fm');
    await app.keyboard.press('Enter');
    expect(await names(app, i)).toEqual(['Fm']);
    expect(await app.locator('.chord-label').count()).toBe(n + 1);
    (await wordsTop(app)).forEach((y, w) => expect(Math.abs(y - before[w])).toBeLessThan(0.1));
  }
  // The chord sits between the line above and its own words, touching neither.
  const chordBox = (await chord(app, 1).boundingBox())!;
  const own = await letters(line(app, 4));
  const above = await letters(line(app, 2));
  expect(chordBox.y + chordBox.height / 2).toBeLessThan(own[0].y - 12);
  expect(chordBox.y + chordBox.height / 2).toBeGreaterThan(above[0].y + 14);
});

test('an empty line still shows as a break between verses that have chords', async ({ app }) => {
  const l = (text: string) => ({ text, chords: [{ at: 1, symbol: 'Am' }] });
  await openSong(app, { lines: [l('אחת'), l('שתיים'), '', l('שלוש'), l('ארבע')] });
  const [a, b, c, d] = await wordsTop(app);
  expect(c - b).toBeGreaterThan(b - a + 9);
  expect(d - c).toBeCloseTo(b - a, 0);
});

test('in chord mode every height between the first and last line takes a chord', async ({ app }) => {
  await openSong(app, { lines: ['אחת', '', 'שתיים', '', { text: 'שלוש', chords: [{ at: 1, symbol: 'Am' }] }, 'ארבע', '', '', 'חמש'] });
  await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
  const first = (await line(app, 0).boundingBox())!;
  const last = (await line(app, 8).boundingBox())!;
  for (let y = Math.ceil(first.y) + 1; y < last.y + last.height; y += 2) {
    await app.mouse.move(first.x + 100, y);
    await expect(app.locator('.ghost'), `height ${y}`).toHaveCount(1);
  }
});
