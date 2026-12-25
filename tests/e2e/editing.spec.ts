import { chord, expect, line, openFile, openSong, test } from './app';

const texts = (app: import('@playwright/test').Page) => app.locator('.block.line').allTextContents();
const paste = (app: import('@playwright/test').Page, text: string) =>
  app.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test('Enter, Backspace and Delete split and join lines and keep the chords', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'שלום עולם', chords: [{ at: 0, symbol: 'C' }, { at: 5, symbol: 'G' }] }, 'סוף'] });
  await line(app, 0).click();
  await app.keyboard.press('Home');
  for (let i = 0; i < 5; i++) await app.keyboard.press('ArrowLeft');
  await app.keyboard.press('Enter');
  expect(await texts(app)).toEqual(['שלום ', 'עולם', 'סוף']);
  await expect(line(app, 1).locator('[data-chord]')).toHaveCount(1);
  await app.keyboard.press('Backspace');
  expect(await texts(app)).toEqual(['שלום עולם', 'סוף']);
  await expect(app.locator('.chord-label')).toHaveText(['C', 'G']);
  await app.keyboard.press('End');
  await app.keyboard.press('Delete');
  expect(await texts(app)).toEqual(['שלום עולםסוף']);
});

test('Enter at the start of a line opens a line above it, chords included', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'שלום', chords: [{ at: 1, symbol: 'C' }] }] });
  await line(app, 0).click();
  await app.keyboard.press('Home');
  await app.keyboard.press('Enter');
  expect(await texts(app)).toEqual(['', 'שלום']);
  await expect(line(app, 1).locator('[data-chord]')).toHaveCount(1);
});

test('arrows move between lines and columns', async ({ app }) => {
  await openSong(app, { lines: ['אחת', 'שתיים', { text: 'שלוש', columnBreak: true }] });
  await line(app, 0).click();
  await app.keyboard.press('ArrowDown');
  await app.keyboard.press('ArrowDown');
  await app.keyboard.press('End');
  await app.keyboard.type('!');
  expect(await texts(app)).toEqual(['אחת', 'שתיים', 'שלוש!']);
});

test('pasting a whole song gives one line per row, with section names', async ({ app }) => {
  await line(app, 0).click();
  await paste(app, '[בית]\r\nשורה ראשונה\r\n\r\nשורה שנייה\r\n');
  expect(await texts(app)).toEqual(['בית', 'שורה ראשונה', '', 'שורה שנייה']);
  await expect(line(app, 0)).toHaveAttribute('data-kind', 'section');
  await app.keyboard.type(' סוף');
  expect((await texts(app))[3]).toBe('שורה שנייה סוף');
});

test('typing [name] makes a section', async ({ app }) => {
  await line(app, 0).click();
  await app.keyboard.type('[פזמון]');
  await expect(line(app, 0)).toHaveText('פזמון');
  await expect(line(app, 0)).toHaveAttribute('data-kind', 'section');
});

test('title, artist and first line: Enter moves on', async ({ app }) => {
  await app.locator('.block.title').click();
  await app.keyboard.type('השיר שלי');
  await app.keyboard.press('Enter');
  await app.keyboard.type('אני');
  await app.keyboard.press('Enter');
  await app.keyboard.type('מילים');
  await expect(app.locator('.block.title')).toHaveText('השיר שלי');
  await expect(app.locator('.block.artist')).toHaveText('אני');
  await expect(line(app, 0)).toHaveText('מילים');
});

test('undo covers layout changes and hides nothing', async ({ app }) => {
  await openSong(app, { lines: ['אחת', { text: 'שתיים', columnBreak: true }, { text: 'שלוש', columnBreak: true }], settings: { columns: 3 } });
  await app.getByRole('button', { name: '2 עמודות' }).click();
  await expect(app.locator('.page')).toHaveCount(2);
  await app.keyboard.press('Control+z');
  await app.getByRole('button', { name: 'ביטול', exact: true }).click({ timeout: 500 }).catch(() => {});
  await expect(app.locator('.page')).toHaveCount(1);
  expect(await texts(app)).toEqual(['אחת', 'שתיים', 'שלוש']);
});

test('work is saved while typing and is there after a refresh', async ({ app }) => {
  await app.locator('.block.title').click();
  await app.keyboard.type('ראשון');
  await app.waitForTimeout(600);
  await app.keyboard.type(' ושני');
  await app.getByRole('button', { name: 'הגדלת הגופן' }).click();
  await app.reload();
  await expect(app.locator('.block.title')).toHaveText('ראשון ושני');
  await expect(app.getByRole('group', { name: 'גודל גופן' }).locator('.value')).toHaveText('15');
});

test('songs are listed, opened, deleted and brought back', async ({ app }) => {
  await openSong(app, { title: 'שיר א', lines: ['א'] });
  await openSong(app, { title: 'שיר ב', lines: ['ב'] });
  await expect(app.locator('.songs li')).toHaveCount(2);
  await app.locator('.songs .song', { hasText: 'שיר א' }).click();
  await expect(app.locator('.block.title')).toHaveText('שיר א');
  await app.getByRole('button', { name: 'מחיקה: שיר א' }).click();
  await expect(app.locator('.songs .song', { hasText: 'שיר א' })).toHaveCount(0);
  await app.getByRole('button', { name: 'ביטול המחיקה' }).click();
  await expect(app.locator('.songs .song', { hasText: 'שיר א' })).toHaveCount(1);
  await expect(app.locator('.songs .song', { hasText: 'שיר ב' })).toHaveCount(1);
});

test('a broken file is refused and the open song is untouched', async ({ app }) => {
  await openSong(app, { title: 'שלי', lines: ['א'] });
  await openFile(app, '{"pages":"x"}');
  await expect(app.locator('.toast')).toContainText('לא נראה כמו שיר');
  await expect(app.locator('.block.title')).toHaveText('שלי');
  await expect(chord(app, 0)).toHaveCount(0);
});

test('the interface switches to English and back', async ({ app }) => {
  await app.getByRole('button', { name: 'English' }).click();
  await expect(app.getByRole('button', { name: 'Save PDF' })).toBeVisible();
  await app.reload();
  await expect(app.getByRole('button', { name: 'New song' })).toBeVisible();
});

test('the whole song can be selected, replaced, cut and pasted', async ({ app }) => {
  const song = { title: 'שם', artist: 'אמן', lines: [{ text: 'הלילה יורד', chords: [{ at: 0, symbol: 'Am' }] }, 'שורה', { text: 'סוף', chords: [{ at: 1, symbol: 'G' }] }] };
  const texts = () => app.locator('.block').allTextContents();
  const whole = ['שם', 'אמן', 'הלילה יורד', 'שורה', 'סוף'];
  const selectAll = async () => {
    await line(app, 1).click();
    await app.keyboard.press('Control+a');
  };
  await openSong(app, song);
  await selectAll();
  // Pasting the song over itself gives the same song, with each chord once.
  await app.keyboard.press('Control+c');
  await app.keyboard.press('Control+v');
  expect(await texts()).toEqual(whole);
  await expect(app.locator('.chord-label')).toHaveText(['Am', 'G']);
  for (const key of ['Backspace', 'Control+x', 'x']) {
    await selectAll();
    await app.keyboard.press(key);
    expect(await texts()).toEqual([key === 'x' ? 'x' : '', '', '']);
    await expect(app.locator('.chord-label')).toHaveCount(0);
    await app.getByRole('button', { name: 'ביטול', exact: true }).click();
    expect(await texts()).toEqual(whole);
    await expect(app.locator('.chord-label')).toHaveText(['Am', 'G']);
  }
});

for (const [name, lines] of [
  ['one line', [{ text: 'הלילה יורד', chords: [{ at: 0, symbol: 'Am' }, { at: 7, symbol: 'G' }] }]],
  ['only chords', [{ text: ' '.repeat(40), chords: [{ at: 3, symbol: 'Am' }, { at: 30, symbol: 'G' }] }]],
  ['a section name first', [{ text: 'פתיחה', kind: 'section' as const }, { text: 'הלילה', spacing: 0.4, chords: [{ at: 1, symbol: 'Am' }, { at: 3, symbol: 'G' }] }]],
] as const) {
  test(`Ctrl+A and erasing leave an empty page (${name})`, async ({ app }) => {
    for (const title of ['שם', '']) {
      for (const key of ['Backspace', 'Delete', 'Control+x', 'x']) {
        await openSong(app, { title, lines: [...lines] });
        await line(app, lines.length - 1).click();
        await app.keyboard.press('Control+a');
        await app.keyboard.press(key);
        expect(await app.locator('.block').allTextContents()).toEqual([key === 'x' ? 'x' : '', '', '']);
        await expect(app.locator('.chord-label')).toHaveCount(0);
        if (key !== 'x') await expect(line(app, 0)).toHaveAttribute('data-kind', 'lyric');
        if (key !== 'x') expect(await line(app, 0).evaluate((e) => e.style.letterSpacing)).toBe('');
        await app.getByRole('button', { name: 'ביטול', exact: true }).click();
        await expect(app.locator('.chord-label')).toHaveText(['Am', 'G']);
      }
    }
  });
}
