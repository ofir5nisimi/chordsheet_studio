import type { Page } from '@playwright/test';
import { centerX, chord, expect, letters, line, openSong, pdfItems, test } from './app';

const paste = (app: Page, where: string, text: string, html = '') =>
  app.evaluate(
    ([selector, plain, rich]) => {
      const data = new DataTransfer();
      data.setData('text/plain', plain);
      if (rich) data.setData('text/html', rich);
      document.querySelector(selector)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [where, text, html],
  );
const texts = (app: Page) => app.locator('.block.line').evaluateAll((els) => els.map((e) => e.textContent!.trimEnd()));

/** Laid out like a Hebrew chord page: the chords go left to right against the right side. */
const HEBREW = `אקורדים לשיר הנהר שלי של להקה לדוגמה
שנה טון

בית 1:
D#m~~~~~~~~~~~~~Am
הנהר~שלי~שקט~עכשיו
~A#~~~~~~Fm7b5~~
והסירה~מפליגה~אט

פזמון:
G~~~~~~~C
שיר~של~ים
`.replace(/~/g, '\u00a0');

const overLetter = async (app: Page, at: number, row: number, index: number) =>
  expect(Math.abs((await centerX(chord(app, at))) - (await letters(line(app, row)))[index].x)).toBeLessThan(0.7);

test('a song copied from a web page becomes a new song, every chord above its letter', async ({ app }) => {
  await app.getByRole('button', { name: 'הדבקת שיר' }).click();
  await paste(app, '.paste-song textarea', HEBREW);
  await expect(app.getByRole('dialog')).toHaveCount(0);
  await expect(app.locator('.toast')).toHaveText('זוהו 6 אקורדים');
  await expect(app.locator('.block.title')).toHaveText('הנהר שלי');
  await expect(app.locator('.block.artist')).toHaveText('להקה לדוגמה');
  expect(await texts(app)).toEqual(['בית 1', 'הנהר שלי שקט עכשיו', 'והסירה מפליגה אט', '', 'פזמון', 'שיר של ים']);
  await expect(app.locator('.chord-label')).toHaveText(['Am', 'D♯m', 'Fm7♭5', 'A♯', 'C', 'G']);
  await overLetter(app, 0, 1, 0);
  await overLetter(app, 1, 1, 16);
  await overLetter(app, 2, 2, 4);
  // It is saved as a song of its own.
  await app.reload();
  await expect(app.locator('.songs .song')).toHaveText([/הנהר שלי/]);
  await expect(app.locator('.chord-label')).toHaveCount(6);
});

test('pasting into the page: whole lines, one undo, and the rest of the song stays', async ({ app }) => {
  await openSong(app, { title: 'שלי', lines: [{ text: 'שורה קיימת', chords: [{ at: 0, symbol: 'C' }] }, 'סוף'] });
  await line(app, 0).click();
  await paste(app, '.ProseMirror', 'Em\nמילים חדשות\n');
  expect(await texts(app)).toEqual(['שורה קיימת', 'מילים חדשות', 'סוף']);
  await expect(app.locator('.chord-label')).toHaveText(['C', 'Em']);
  await expect(app.locator('.block.title')).toHaveText('שלי');
  await app.keyboard.press('Control+z');
  expect(await texts(app)).toEqual(['שורה קיימת', 'סוף']);
});

test('chords pasted into a song that was moved to another key look as they were copied', async ({ app }) => {
  await openSong(app, { settings: { transpose: 2, capo: 5 }, lines: [{ text: 'שורה קיימת', chords: [{ at: 0, symbol: 'C' }] }] });
  await line(app, 0).click();
  await paste(app, '.ProseMirror', 'Em  D\nמילים חדשות\n');
  await expect(app.locator('.chord-label').nth(1)).toHaveText('D');
  await expect(app.locator('.chord-label').nth(2)).toHaveText('Em');
});

test('text from a document with letters of different widths', async ({ app }) => {
  // The chord stands over the last word when the row is drawn in Arial. Counting letters would put it elsewhere.
  const words = 'illi illi illi illi WWWW';
  const spaces = await app.evaluate((w) => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = '16px Arial';
    return Math.round(c.measureText(w.slice(0, 20)).width / c.measureText(' ').width);
  }, words);
  const row = '\u00a0'.repeat(spaces) + 'Am';
  await app.getByRole('button', { name: 'הדבקת שיר' }).click();
  await paste(app, '.paste-song textarea', `${row}\n${words}`, `<p style="font-family:Arial">${row}</p><p style="font-family:Arial">${words}</p>`);
  await overLetter(app, 0, 0, 20);
});

test('text without chords is still a song', async ({ app }) => {
  await app.getByRole('button', { name: 'הדבקת שיר' }).click();
  await app.getByRole('dialog').getByRole('textbox').fill('רק מילים\nבלי אקורדים');
  await app.getByRole('button', { name: 'יצירת השיר' }).click();
  expect(await texts(app)).toEqual(['רק מילים', 'בלי אקורדים']);
  await expect(app.locator('.toast')).toContainText('בלי אקורדים');
});

test('capo: the page shows the chords that are played, print and PDF too', async ({ app }) => {
  await openSong(app, { title: 'שיר', artist: 'זמר', lines: [{ text: 'הלילה יורד על העיר', chords: [{ at: 0, symbol: 'B♭' }, { at: 7, symbol: 'Gm' }, { at: 14, symbol: 'B♭' }] }] });
  const before = await centerX(chord(app, 1));
  const capo = app.getByRole('group', { name: 'קאפו' });
  for (let i = 0; i < 3; i++) await capo.getByRole('button', { name: 'קאפו סריג אחד למעלה' }).click();
  await expect(app.locator('.chord-label')).toHaveText(['G', 'Em', 'G']);
  await expect(app.getByRole('group', { name: 'טרנספוזיציה' })).toContainText('B♭');
  await expect(app.locator('.panel .note')).toHaveText('מנגנים אקורדים של G');
  await expect(app.locator('.sheet .capo')).toHaveText('קאפו 3');
  expect(await centerX(chord(app, 1))).toBeCloseTo(before, 0);

  const flat = (await pdfItems(await app.pdf({ preferCSSPageSize: true })))[0].map((i) => i.s).join(' ');
  expect(flat).toMatch(/קאפו/);
  expect(flat).toMatch(/\bEm\b/);

  // A chord added now is written as it is played, and stays right without the capo.
  const l = (await letters(line(app, 0)))[10];
  await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
  await app.mouse.click(l.x, l.y);
  await app.keyboard.type('D');
  await app.keyboard.press('Enter');
  await expect(app.locator('.chord-label').filter({ hasText: /^D$/ })).toHaveCount(1);
  for (let i = 0; i < 3; i++) await capo.getByRole('button', { name: 'קאפו סריג אחד למטה' }).click();
  await expect(app.locator('.chord-label').filter({ hasText: /^F$/ })).toHaveCount(1);
  await expect(app.locator('.sheet .capo')).toHaveCount(0);
});

test('a pasted song with a capo shows the same chords as the page it came from', async ({ app }) => {
  await app.getByRole('button', { name: 'הדבקת שיר' }).click();
  await paste(app, '.paste-song textarea', 'Paper Boats Chords by The Samples\nCapo: 3rd fret\n\n[Verse 1]\nG        D/F#    Em7\nMorning light on the river\n');
  await expect(app.locator('.chord-label')).toHaveText(['G', 'D/F♯', 'Em7']);
  await expect(app.locator('.sheet .capo')).toHaveText('Capo 3');
  await expect(app.getByRole('group', { name: 'טרנספוזיציה' })).toContainText('Gm');
});

test('chords that stand close together get just enough space not to touch', async ({ app }) => {
  await app.getByRole('button', { name: 'הדבקת שיר' }).click();
  await paste(app, '.paste-song textarea', 'Bmaj7~~~F#m7~Am\nערב~יורד~על~המים\nG~~~~~~~C\nשיר~של~ים~כאן\n'.replace(/~/g, '\u00a0'));
  const boxes = await app.locator('.chord-label').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes).toHaveLength(5);
  for (const [a, b] of [[0, 1], [1, 2]]) expect(boxes[a].left - boxes[b].right).toBeGreaterThan(2);
  const [middle, letter, gap] = [await centerX(chord(app, 1)), (await letters(line(app, 0)))[4], await line(app, 0).evaluate((e) => parseFloat(getComputedStyle(e).letterSpacing))];
  expect(gap).toBeGreaterThan(0);
  // The added space is on the right of the letter.
  expect(Math.abs(middle - (letter.x - gap / 2))).toBeLessThan(0.7);
  // A line with room is left as it was.
  expect(await line(app, 1).evaluate((e) => getComputedStyle(e).letterSpacing)).toMatch(/normal|^0px/);
});
