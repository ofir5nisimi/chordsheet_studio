import type { Page } from '@playwright/test';
import { centerX, chord, expect, line, openSong, test } from './app';

const texts = (app: Page) => app.locator('.block.line').allTextContents().then((all) => all.map((s) => s.trimEnd()));
const symbols = (app: Page, i: number) => line(app, i).locator('[data-chord]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.chord));
const xs = async (app: Page) => {
  const n = await app.locator('.chord-label').count();
  return Promise.all(Array.from({ length: n }, (_, i) => centerX(chord(app, i))));
};
const menu = async (app: Page, name: string, item: string) => {
  await app.getByRole('button', { name: `פעולות על ${name}`, exact: true }).click();
  await app.getByRole('menuitem', { name: item }).click();
};
const verse = [
  { text: 'בית 1', kind: 'section' as const },
  { text: 'אוויר הרים צלול כיין', chords: [{ at: 0, symbol: 'Am' }, { at: 11, symbol: 'Dm' }, { at: 19, symbol: 'E7', dx: 2 }] },
  { text: 'וריח אורנים נישא', chords: [{ at: 5, symbol: 'G' }] },
];
const chorus = [{ text: 'פזמון', kind: 'section' as const }, { text: 'ירושלים של זהב', chords: [{ at: 3, symbol: 'C' }] }];

for (const dir of ['rtl', 'ltr'] as const) {
  test(`duplicate a verse and type only new words: the chords do not move (${dir})`, async ({ app }) => {
    await openSong(app, { lines: verse, settings: { dir, columns: 1 } });
    const original = await xs(app);
    await menu(app, 'בית 1', 'שכפול החלק');
    expect(await texts(app)).toEqual(['בית 1', 'אוויר הרים צלול כיין', 'וריח אורנים נישא', 'בית 2', 'אוויר הרים צלול כיין', 'וריח אורנים נישא']);
    const check = async () => {
      const now = await xs(app);
      expect(now.length).toBe(8);
      // Matched by name: the order in the text turns around when Hebrew words become English ones.
      const copied = (await app.locator('.chord-label').allTextContents()).slice(4);
      ['Am', 'Dm', 'E7', 'G'].forEach((name, i) => expect(Math.abs(now[4 + copied.indexOf(name)] - original[i])).toBeLessThan(0.6));
    };
    await check();
    // The first line is already selected. Check the chords after every single letter.
    const [first, second] = dir === 'rtl' ? ['מילים חדשות לגמרי כאן', 'קצר'] : ['Brand new words go here', 'Short'];
    for (const letter of first) {
      await app.keyboard.type(letter);
      await check();
    }
    await app.keyboard.press('Tab');
    await app.keyboard.type(second);
    await check();
    expect(await texts(app)).toEqual(['בית 1', 'אוויר הרים צלול כיין', 'וריח אורנים נישא', 'בית 2', first, second]);
    expect((await symbols(app, 4)).sort()).toEqual(['Am', 'Dm', 'E7']);
    await app.reload();
    await check();
  });
}

test('words can also be erased letter by letter and written again', async ({ app }) => {
  await openSong(app, { lines: verse, settings: { columns: 1 } });
  const original = await xs(app);
  await line(app, 1).click();
  await app.keyboard.press('Home');
  for (let i = 0; i < 20; i++) await app.keyboard.press('Delete');
  expect((await texts(app))[1]).toBe('');
  await app.keyboard.type('שלום לך');
  expect((await texts(app))[1]).toBe('שלום לך');
  (await xs(app)).forEach((x, i) => expect(Math.abs(x - original[i])).toBeLessThan(0.6));
});

test('new words pasted over the old ones, several lines at once, keep the chords', async ({ app }) => {
  await openSong(app, { lines: verse, settings: { columns: 1 } });
  const original = await xs(app);
  await line(app, 1).click();
  await app.keyboard.press('Home');
  await app.keyboard.press('Shift+ArrowDown');
  await app.keyboard.press('Shift+End');
  // The browser reports a new selection a moment later. A person is never this fast.
  await app.waitForTimeout(60);
  await app.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'שורה ראשונה חדשה\nשורה שנייה חדשה\n');
    document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  expect(await texts(app)).toEqual(['בית 1', 'שורה ראשונה חדשה', 'שורה שנייה חדשה']);
  (await xs(app)).forEach((x, i) => expect(Math.abs(x - original[i])).toBeLessThan(0.6));
});

test('after the new words are in, chords follow their words again', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'שלום עולם יפה', chords: [{ at: 6, symbol: 'Am' }] }, 'סוף'], settings: { columns: 1 } });
  await line(app, 0).click();
  await app.keyboard.press('Home');
  await app.keyboard.press('Shift+End');
  await app.keyboard.type('בוקר טוב לכולם');
  await app.keyboard.press('ArrowDown');
  const x = await centerX(chord(app, 0));
  await app.keyboard.press('ArrowUp');
  await app.keyboard.press('Home');
  await app.keyboard.type('אבג ');
  expect(await centerX(chord(app, 0))).toBeLessThan(x - 15);
});

test('copy a section, paste it after another one or under an empty name', async ({ app }) => {
  await openSong(app, { lines: [...verse, '', ...chorus, '', { text: 'גשר', kind: 'section' }] });
  await menu(app, 'בית 1', 'העתקת החלק');
  await menu(app, 'פזמון', 'הדבקת החלק כאן');
  expect(await texts(app)).toEqual(['בית 1', 'אוויר הרים צלול כיין', 'וריח אורנים נישא', '', 'פזמון', 'ירושלים של זהב', '', 'בית 2', 'אוויר הרים צלול כיין', 'וריח אורנים נישא', '', 'גשר']);
  await line(app, 11).click({ button: 'right' });
  await app.getByRole('menuitem', { name: 'הדבקת החלק כאן' }).click();
  expect((await texts(app)).slice(11)).toEqual(['גשר', 'אוויר הרים צלול כיין', 'וריח אורנים נישא']);
  expect(await symbols(app, 12)).toEqual(['Am', 'Dm', 'E7']);
  await app.keyboard.press('Control+z');
  await app.keyboard.press('Control+z');
  expect((await texts(app)).length).toBe(8);
});

test('undo while replacing words brings back the words and the chords', async ({ app }) => {
  await openSong(app, { lines: verse, settings: { columns: 1 } });
  const original = await xs(app);
  await line(app, 1).click();
  await app.keyboard.press('Home');
  await app.keyboard.press('Shift+End');
  await app.keyboard.type('אבג דהו');
  for (let i = 0; i < 8 && (await texts(app))[1] !== verse[1].text; i++) await app.keyboard.press('Control+z');
  expect((await texts(app))[1]).toBe(verse[1].text);
  (await xs(app)).forEach((x, i) => expect(Math.abs(x - original[i])).toBeLessThan(0.6));
});

test('delete a section, and an emptied line goes away with its chords', async ({ app }) => {
  await openSong(app, { lines: [...verse, ...chorus] });
  await menu(app, 'בית 1', 'מחיקת החלק');
  expect(await texts(app)).toEqual(['פזמון', 'ירושלים של זהב']);
  await line(app, 1).click();
  await app.keyboard.press('Home');
  await app.keyboard.press('Shift+End');
  for (let i = 0; i < 3; i++) await app.keyboard.press('Backspace');
  expect(await texts(app)).toEqual(['פזמון']);
  await expect(app.locator('.chord-label')).toHaveCount(0);
});

test('without section names, the lines around the cursor up to the empty lines are duplicated', async ({ app }) => {
  await openSong(app, { lines: ['אחת', 'שתיים', '', 'שלוש'] });
  await line(app, 0).click();
  await app.getByRole('button', { name: 'שכפול החלק' }).click();
  await app.keyboard.type('חדש');
  expect(await texts(app)).toEqual(['אחת', 'שתיים', '', 'חדש', 'שתיים', '', 'שלוש']);
});
