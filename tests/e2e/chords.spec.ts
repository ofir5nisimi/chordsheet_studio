import { addChord, centerX, chord, expect, letters, line, openSong, test } from './app';

const TEXT = { rtl: 'אוויר הרים צלול כיין וריח אורנים', ltr: 'Yesterday all my troubles seemed so far' };
const chordMode = (app: import('@playwright/test').Page) => app.getByRole('button', { name: 'אקורדים', exact: true }).click();

for (const dir of ['rtl', 'ltr'] as const) {
  for (const fontSize of [10, 14, 20]) {
    test(`a chord lands exactly where clicked (${dir}, font ${fontSize})`, async ({ app }) => {
      await openSong(app, { lines: Array(8).fill(TEXT[dir]), settings: { dir, columns: 1, fontSize } });
      await chordMode(app);
      const first = await letters(line(app, 0));
      const from = Math.min(...first.map((l) => l.left));
      const to = Math.max(...first.map((l) => l.right));
      // On the words, between them, just past the end, and far past it.
      const beyond = dir === 'rtl' ? [from - 9, from - 160] : [to + 9, to + 160];
      const xs = [from + 3, (from + to) / 2, to - 40, from + 60, to - 3, from + 97, ...beyond].map(Math.round);
      for (const [i, x] of xs.entries()) {
        const y = (await letters(line(app, i)))[0].y;
        await addChord(app, x, y, 'F#m7');
        expect(await app.locator('.chord-label').count()).toBe(i + 1);
        expect(Math.abs((await centerX(chord(app, i))) - x)).toBeLessThan(0.6);
      }
    });
  }
}

test('clicks are exact at any zoom', async ({ app }) => {
  await openSong(app, { lines: Array(4).fill(TEXT.rtl) });
  await chordMode(app);
  for (let i = 0; i < 4; i++) {
    await app.getByRole('button', { name: 'הגדלת התצוגה' }).click();
    const l = (await letters(line(app, i)))[7 + i];
    await addChord(app, Math.round(l.x) + 2, l.y, 'G');
    expect(Math.abs((await centerX(chord(app, i))) - Math.round(l.x) - 2)).toBeLessThan(0.6);
  }
});

test('many chords on one line all stay where they were clicked', async ({ app }) => {
  await openSong(app, { lines: [TEXT.rtl], settings: { columns: 1 } });
  await chordMode(app);
  const right = Math.max(...(await letters(line(app, 0))).map((l) => l.right));
  const xs = [30, 75, 120, 165, 210, 330, 420].map((d) => Math.round(right - d));
  for (const x of xs) await addChord(app, x, (await letters(line(app, 0)))[0].y, 'Dm');
  const got = (await Promise.all(xs.map((_, i) => centerX(chord(app, i))))).sort((a, b) => b - a);
  xs.forEach((x, i) => expect(Math.abs(got[i] - x)).toBeLessThan(0.6));
});

test('the picker commits exactly what was typed, and Escape adds nothing', async ({ app }) => {
  await openSong(app, { lines: Array(6).fill(TEXT.rtl) });
  await chordMode(app);
  for (const [i, [typed, shown]] of [['D', 'D'], ['g', 'G'], ['שצ', 'Am'], ['bb/d', 'B♭/D'], ['N.C.', 'N.C.']].entries()) {
    const l = (await letters(line(app, i)))[4];
    await addChord(app, l.x, l.y, typed);
    await expect(chord(app, i)).toHaveText(shown);
  }
  const l = (await letters(line(app, 5)))[4];
  await app.mouse.click(l.x, l.y);
  await app.locator('.picker input').fill('E');
  await app.keyboard.press('Escape');
  await expect(app.locator('.picker')).toHaveCount(0);
  await expect(app.locator('.chord-label')).toHaveCount(5);
});

test('a chord can be dragged to another line, nudged, edited and deleted', async ({ app }) => {
  await openSong(app, { lines: [{ text: TEXT.rtl, chords: [{ at: 3, symbol: 'Am' }] }, TEXT.rtl] });
  const box = (await chord(app, 0).boundingBox())!;
  const target = (await letters(line(app, 1)))[12];
  const grab = { x: Math.round(box.x + box.width / 2), y: box.y + box.height / 2 };
  const before = await centerX(chord(app, 0));
  await app.mouse.move(grab.x, grab.y);
  await app.mouse.down();
  await app.mouse.move(grab.x - 30, grab.y + 10, { steps: 3 });
  await app.mouse.move(Math.round(target.x), target.y, { steps: 5 });
  await app.mouse.up();
  await expect(line(app, 0).locator('[data-chord]')).toHaveCount(0);
  await expect(line(app, 1).locator('[data-chord]')).toHaveCount(1);
  expect(Math.abs((await centerX(chord(app, 0))) - (before + Math.round(target.x) - grab.x))).toBeLessThan(0.7);

  const x = await centerX(chord(app, 0));
  await chord(app, 0).focus();
  await app.keyboard.press('ArrowLeft');
  await chord(app, 0).focus();
  await app.keyboard.press('ArrowLeft');
  expect(await centerX(chord(app, 0))).toBeCloseTo(x - 2, 0);

  await chord(app, 0).click();
  await app.locator('.picker input').fill('Dm7');
  await app.keyboard.press('Enter');
  await expect(chord(app, 0)).toHaveText('Dm7');
  await chord(app, 0).focus();
  await app.keyboard.press('Delete');
  await expect(app.locator('.chord-label')).toHaveCount(0);
  await app.keyboard.press('Control+z');
  await expect(chord(app, 0)).toHaveText('Dm7');
});

test('chords stay above their word while the text around them changes', async ({ app }) => {
  await openSong(app, { lines: [{ text: 'שלום עולם יפה', chords: [{ at: 5, symbol: 'Am' }] }] });
  const above = async (ch: string, n = 0) => {
    const l = (await letters(line(app, 0))).filter((c) => c.ch === ch)[n];
    return Math.abs((await centerX(chord(app, 0))) - l.x);
  };
  expect(await above('ע')).toBeLessThan(0.6);
  await line(app, 0).click();
  await app.keyboard.press('Home');
  await app.keyboard.type('היי ');
  expect(await above('ע')).toBeLessThan(0.6);
  await expect(chord(app, 0)).toHaveText('Am');
});

test('copied chords land at the same distances on the next verse', async ({ app }) => {
  await openSong(app, { lines: [{ text: TEXT.rtl, chords: [{ at: 1, symbol: 'Am' }, { at: 15, symbol: 'G' }] }, '', TEXT.rtl], settings: { columns: 1 } });
  await line(app, 0).click({ position: { x: 500, y: 20 } });
  await app.getByRole('button', { name: 'העתקת אקורדים' }).click();
  await line(app, 2).click();
  await app.getByRole('button', { name: 'הדבקת אקורדים' }).click();
  await expect(app.locator('.chord-label')).toHaveCount(4);
  for (const i of [0, 1]) expect(Math.abs((await centerX(chord(app, i))) - (await centerX(chord(app, i + 2))))).toBeLessThan(0.6);
  await app.keyboard.press('Control+z');
  await expect(app.locator('.chord-label')).toHaveCount(2);
});

test('transpose changes what is shown and comes back exactly', async ({ app }) => {
  await openSong(app, { lines: [{ text: TEXT.rtl, chords: [{ at: 1, symbol: 'C' }, { at: 15, symbol: 'G/B' }] }] });
  await app.getByRole('button', { name: 'חצי טון למעלה' }).click();
  await app.getByRole('button', { name: 'חצי טון למעלה' }).click();
  await expect(app.locator('.chord-label')).toHaveText(['D', 'A/C♯']);
  await app.getByTitle('חזרה לסולם המקורי').click();
  await expect(app.locator('.chord-label')).toHaveText(['C', 'G/B']);
});

test('the picker stays inside its frame and on the screen', async ({ app }) => {
  await openSong(app, { lines: Array(20).fill(TEXT.rtl) });
  await chordMode(app);
  for (const i of [0, 19]) {
    const l = (await letters(line(app, i)))[2];
    await app.mouse.click(l.x, l.y);
    const frame = (await app.locator('.picker').boundingBox())!;
    expect(frame.x).toBeGreaterThan(0);
    expect(frame.y + frame.height).toBeLessThan(1000);
    for (const b of await app.locator('.picker button').all()) {
      const box = (await b.boundingBox())!;
      expect(box.x).toBeGreaterThan(frame.x);
      expect(box.x + box.width).toBeLessThan(frame.x + frame.width);
    }
    await app.keyboard.press('Escape');
  }
});
