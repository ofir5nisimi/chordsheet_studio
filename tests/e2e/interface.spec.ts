import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { centerX, chord, expect, letters, line, openFile, openSong, pdfItems, test } from './app';

const SONG = {
  title: 'שיר ארוך',
  artist: 'אמן',
  lines: Array.from({ length: 60 }, (_, i) => (i % 8 === 0 ? { text: `בית ${i / 8 + 1}`, kind: 'section' as const } : { text: 'הלילה יורד על הרחוב הקטן', chords: [{ at: 0, symbol: 'Am' }, { at: 15, symbol: 'F♯m7' }] })),
};
const print = async (app: Page) => pdfItems(await app.pdf({ preferCSSPageSize: true }));
const download = async (app: Page, button: string) => {
  const [file] = await Promise.all([app.waitForEvent('download'), app.getByRole('button', { name: button }).click()]);
  return readFileSync(await file.path());
};

test('all songs go into one backup file and come back without doubles', async ({ app }) => {
  for (const title of ['ראשון', 'שני', 'שלישי']) await openSong(app, { title, lines: [title] });
  const file = String(await download(app, 'גיבוי כל השירים'));
  await openFile(app, file);
  await expect(app.locator('.toast')).toContainText('כבר נמצאים כאן');
  await expect(app.locator('.songs li')).toHaveCount(3);
  // One song changed since, one deleted: the changed one is kept and its older version is added beside it.
  await line(app, 0).click();
  await app.keyboard.type('שינוי ');
  await app.waitForTimeout(500);
  await app.getByRole('button', { name: 'מחיקה: ראשון' }).click();
  await openFile(app, file);
  await expect(app.locator('.toast')).toContainText('2 שירים נוספו');
  await expect(app.locator('.songs li')).toHaveCount(4);
  await expect(line(app, 0)).toContainText('שינוי');
  // On another computer everything comes back.
  await app.evaluate(() => localStorage.clear());
  await app.reload();
  await openFile(app, file);
  await expect(app.locator('.songs .song', { hasText: 'ראשון' })).toHaveCount(1);
  await app.locator('.songs .song', { hasText: 'ראשון' }).click();
  await expect(app.locator('.block.title')).toHaveText('ראשון');
});

test('a damaged song in a backup does not stop the others', async ({ app }) => {
  await openSong(app, { title: 'טוב', lines: ['א'] });
  const backup = JSON.parse(String(await download(app, 'גיבוי כל השירים')));
  backup.songs.push({ id: 'bad', title: 'x', doc: { type: 'doc' } }, { ...backup.songs[0], id: 'new1' });
  await openFile(app, JSON.stringify(backup));
  await expect(app.locator('.toast')).toContainText('שיר אחד נוסף');
});

test('the new column label removes the move, and undo brings it back', async ({ app }) => {
  await openSong(app, { lines: ['אחת', { text: 'שתיים', columnBreak: true }] });
  const x = async () => (await line(app, 1).boundingBox())!.x;
  const before = await x();
  expect((await print(app))[0].map((i) => i.s).join(' ')).not.toContain('עמודה');
  await app.getByRole('button', { name: 'ביטול המעבר לעמודה חדשה' }).click();
  expect(await x()).toBeGreaterThan(before + 100);
  await app.getByRole('button', { name: 'ביטול', exact: true }).click();
  expect(await x()).toBeCloseTo(before, 0);
});

test('the panel works on the clicked line, also while placing chords', async ({ app }) => {
  await openSong(app, { lines: ['שורה ראשונה', { text: 'שורה שנייה', chords: [{ at: 0, symbol: 'C' }] }, 'שורה שלישית'] });
  await app.getByRole('button', { name: 'אקורדים', exact: true }).click();
  const second = (await letters(line(app, 1)))[6];
  await app.mouse.click(second.x, second.y);
  await app.keyboard.press('Escape');
  const row = (await app.locator('.selected-row').boundingBox())!;
  expect(row.y).toBeLessThan(second.y);
  expect(row.y + row.height).toBeGreaterThan(second.y);
  await app.getByRole('slider', { name: 'ריווח אותיות' }).fill('0.3');
  await app.getByRole('slider', { name: 'ריווח אותיות' }).fill('0.4');
  expect(await app.locator('.block.line').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.letterSpacing))).toEqual(['', '0.4em', '']);
  await app.getByRole('button', { name: 'ביטול', exact: true }).click();
  expect(await line(app, 1).evaluate((e) => e.style.letterSpacing)).toBe('');
});

test('a narrow window opens the songs over the page', async ({ app }) => {
  await openSong(app, { title: 'שלי', lines: ['א'] });
  await app.setViewportSize({ width: 1000, height: 760 });
  await expect(app.locator('.songs')).toHaveCount(0);
  await app.getByRole('button', { name: 'השירים שלי' }).click();
  await expect(app.locator('.songs.drawer li')).toHaveCount(1);
  await app.keyboard.press('Escape');
  await expect(app.locator('.songs')).toHaveCount(0);
  await app.keyboard.press('Control+o');
  await expect(app.getByRole('searchbox')).toBeFocused();
});

test('help opens and closes', async ({ app }) => {
  await app.getByRole('button', { name: 'עזרה' }).click();
  await expect(app.getByRole('dialog', { name: 'עזרה' })).toBeVisible();
  await app.keyboard.press('Escape');
  await expect(app.getByRole('dialog')).toHaveCount(0);
});

test.describe('phone', () => {
  // The height that is really left between the bars of a phone browser.
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  const inView = async (app: Page, el: Locator) => {
    const b = (await el.boundingBox())!;
    const size = app.viewportSize()!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(size.height + 0.5);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(size.width + 0.5);
  };

  test('the song gets nearly the whole screen, and the page itself scrolls', async ({ app }) => {
    await openSong(app, SONG);
    expect((await app.locator('.topbar').boundingBox())!.height).toBeLessThanOrEqual(50);
    await app.evaluate(() => scrollTo(0, 900));
    // Scrolling the document is what makes a phone browser hide its address bar.
    expect(await app.evaluate(() => [scrollY, document.querySelector('.stage')!.scrollTop])).toEqual([900, 0]);
    expect((await app.locator('.topbar').boundingBox())!.y).toBe(0);
    await expect(app.locator('.toast')).toHaveCount(0);
    const covered = await app.evaluate(() => [80, 300, 655].map((y) => !!document.elementFromPoint(190, y)?.closest('.stage')));
    expect(covered).toEqual([true, true, true]);
  });

  for (const where of ['first', 'middle', 'last'] as const) {
    test(`the chord strip is whole and its line stays in view, ${where} line, also with the keyboard`, async ({ app }) => {
      await openSong(app, { title: 'שיר', artist: 'זמר', lines: Array.from({ length: 40 }, (_, i) => `שורה מספר ${i + 1} בשיר`) });
      await app.getByRole('button', { name: 'אקורדים', exact: true }).tap();
      const target = line(app, { first: 0, middle: 20, last: 39 }[where]);
      await target.scrollIntoViewIfNeeded();
      const l = (await letters(target))[5];
      await app.touchscreen.tap(Math.round(l.x), l.y);
      const picker = app.locator('.picker');
      const check = async () => {
        for (const el of [picker, picker.locator('input'), picker.getByRole('button', { name: 'סגירה' }), target]) await inView(app, el);
        const [strip, row, bar] = await Promise.all([picker, target, app.locator('.topbar')].map((x) => x.boundingBox()));
        expect(row!.y + row!.height).toBeLessThanOrEqual(strip!.y + 0.5);
        expect(row!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 0.5);
      };
      await check();
      await picker.locator('input').tap();
      // The keyboard takes the lower part of the screen.
      await app.setViewportSize({ width: 390, height: 350 });
      await app.waitForTimeout(100);
      await check();
      await picker.locator('input').fill('F#m7');
      await picker.getByRole('button', { name: 'הוספה' }).tap();
      await expect(chord(app, 0)).toHaveText('F♯m7');
      expect(Math.abs((await centerX(chord(app, 0))) - Math.round(l.x))).toBeLessThan(0.6);
    });
  }

  test('shows the column of the cursor, and 2 starts writing in column 2', async ({ app }) => {
    await openSong(app, { title: 'פרח', lines: ['שם בעפר ותכלת', 'חלקת שלום ישנה', 'נומי פרח נומי'] });
    const bar = app.getByRole('group', { name: 'עמודות' });
    const one = bar.getByRole('button', { name: 'מעבר לעמודה 1' });
    const two = bar.getByRole('button', { name: 'מעבר לעמודה 2' });
    await line(app, 1).tap();
    await expect(one).toHaveAttribute('aria-pressed', 'true');
    await expect(two).toHaveAttribute('aria-pressed', 'false');

    await two.tap();
    await expect(two).toHaveAttribute('aria-pressed', 'true');
    await app.keyboard.type('בית שני');
    await app.keyboard.press('Enter');
    await app.keyboard.type('עוד שורה');
    await expect(app.locator('.column-label')).toHaveText('עמודה 2');

    // Back to the first column: it goes on after its last line, and the second one stays as it is.
    await one.tap();
    await expect(one).toHaveAttribute('aria-pressed', 'true');
    await app.keyboard.press('Enter');
    await app.keyboard.type('סוף הבית');
    await two.tap();
    await app.keyboard.type('!');
    await expect(app.locator('.block.line')).toHaveText(['שם בעפר ותכלת', 'חלקת שלום ישנה', 'נומי פרח נומי', 'סוף הבית', 'בית שני', 'עוד שורה!']);

    // A tap on a line of the other column changes the mark too.
    await line(app, 0).tap();
    await expect(one).toHaveAttribute('aria-pressed', 'true');

    // On the printed page they really are two columns.
    const items = (await print(app)).flat();
    const x = (s: string) => items.find((i) => i.s.includes(s))!.x;
    expect(x('שני')).toBeLessThan(x('חלקת') - 150);
    expect(Math.abs(x('עוד') - x('שני'))).toBeLessThan(80);
  });

  test('the column buttons follow the page of the cursor, and stay clear of it', async ({ app }) => {
    await openSong(app, { settings: { columns: 3 }, lines: Array.from({ length: 200 }, (_, i) => `שורה מספר ${i + 1}`) });
    const bar = app.getByRole('group', { name: 'עמודות' });
    await line(app, 0).tap();
    await bar.getByRole('button', { name: 'מעבר לעמודה 3' }).tap();
    await expect(bar.getByRole('button', { name: 'מעבר לעמודה 3' })).toHaveAttribute('aria-pressed', 'true');
    await expect(bar).toContainText('דף 1');
    const caret = () => app.evaluate(() => getSelection()!.getRangeAt(0).startContainer.parentElement!.closest('.block')!.getBoundingClientRect().toJSON() as DOMRect);
    const clear = async () => {
      const [c, b, top] = [await caret(), (await bar.boundingBox())!, (await app.locator('.topbar').boundingBox())!];
      expect(c.bottom).toBeLessThanOrEqual(b.y);
      expect(c.top).toBeGreaterThanOrEqual(top.y + top.height);
    };
    await clear();
    await app.setViewportSize({ width: 390, height: 350 });
    for (let i = 0; i < 6; i++) await app.keyboard.press('ArrowDown');
    await expect(bar).toContainText('דף 2');
    await expect(bar.getByRole('button', { name: 'מעבר לעמודה 1' })).toHaveAttribute('aria-pressed', 'true');
    await clear();
    const before = await app.evaluate(() => scrollY);
    await app.keyboard.type('אב');
    expect(Math.abs((await app.evaluate(() => scrollY)) - before)).toBeLessThan(2);
  });

  test('with the settings open a tap only selects the line', async ({ app }) => {
    await openSong(app, SONG);
    await app.getByRole('button', { name: 'אקורדים', exact: true }).tap();
    await app.getByRole('button', { name: 'הגדרות' }).tap();
    await line(app, 2).tap();
    await expect(app.locator('.picker')).toHaveCount(0);
    await expect(app.locator('.panel input[type=range]')).toBeVisible();
    await inView(app, app.locator('.panel').getByRole('button', { name: 'סגירה' }));
    await app.locator('.panel').getByRole('button', { name: 'סגירה' }).tap();
    await line(app, 2).tap();
    await expect(app.locator('.picker')).toBeVisible();
  });

  test('a chord that is there can be changed and deleted from the strip', async ({ app }) => {
    await openSong(app, SONG);
    await app.getByRole('button', { name: 'אקורדים', exact: true }).tap();
    const before = await app.locator('.chord-label').count();
    await chord(app, 0).tap();
    const picker = app.locator('.picker');
    await expect(picker.getByRole('button', { name: 'שינוי' })).toBeVisible();
    await picker.getByRole('button', { name: 'מחיקת האקורד' }).tap();
    await expect(app.locator('.chord-label')).toHaveCount(before - 1);
    await expect(picker).toHaveCount(0);
  });

  test('large letters in one column, chords above their words, nothing wider than the screen', async ({ app }) => {
    await openSong(app, SONG);
    const all = await letters(line(app, 1));
    const c = (await chord(app, 0).boundingBox())!;
    expect(c.y + c.height / 2).toBeLessThan(all[0].y - 14);
    for (const [i, at] of [0, 15].entries()) expect(Math.abs((await centerX(chord(app, i))) - all[at].x)).toBeLessThan(0.6);
    expect(await line(app, 1).evaluate((e) => e.getBoundingClientRect().height / (e as HTMLElement).offsetHeight * parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(16, 0);
    const wide = await app.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('.stage')!.scrollWidth]);
    expect(Math.max(...wide)).toBeLessThanOrEqual(390);
  });

  test('a tap adds a chord exactly there, without the keyboard', async ({ app }) => {
    await openSong(app, { lines: ['הלילה יורד על הרחוב הקטן', 'שורה שנייה'] });
    await app.getByRole('button', { name: 'אקורדים', exact: true }).tap();
    const l = (await letters(line(app, 0)))[8];
    await app.touchscreen.tap(Math.round(l.x), l.y);
    await expect(app.locator('.picker input')).not.toBeFocused();
    await app.locator('.picker').getByRole('option', { name: 'G', exact: true }).tap();
    expect(Math.abs((await centerX(chord(app, 0))) - Math.round(l.x))).toBeLessThan(0.6);
  });

  test('print and PDF are the real pages, the same as on a computer', async ({ app }) => {
    await openSong(app, SONG);
    const scrolled = () => app.evaluate(() => scrollY);
    await app.evaluate(() => scrollTo(0, 1500));
    await app.getByRole('button', { name: 'הגדרות' }).tap();
    const fromPhone = { print: await print(app), pdf: await pdfItems(await download(app, 'שמירת PDF')) };
    // Back in one column afterwards.
    expect(await app.locator('.page.plain').count()).toBe(1);
    await expect.poll(scrolled).toBe(1500);
    await app.setViewportSize({ width: 1480, height: 1000 });
    await expect(app.locator('.page.plain')).toHaveCount(0);
    const pages = await app.locator('.page').count();
    const fromComputer = { print: await print(app), pdf: await pdfItems(await download(app, 'שמירת PDF')) };
    for (const kind of ['print', 'pdf'] as const) {
      expect(fromPhone[kind].length).toBe(pages);
      const flat = (all: typeof fromPhone.print) => all.flat().map((i) => i.s);
      expect(flat(fromPhone[kind])).toEqual(flat(fromComputer[kind]));
      fromPhone[kind].flat().forEach((item, i) => {
        const other = fromComputer[kind].flat()[i];
        expect(Math.hypot(item.x - other.x, item.y - other.y)).toBeLessThan(0.7);
      });
    }
  });

  test('settings, printed page view and songs', async ({ app }) => {
    await openSong(app, SONG);
    await line(app, 1).tap();
    await app.getByRole('button', { name: 'הגדרות' }).tap();
    await expect(app.getByText('2 דפים', { exact: true })).toBeVisible();
    await app.getByRole('button', { name: 'עמודה אחת' }).tap();
    await expect(app.getByText('3 דפים', { exact: true })).toBeVisible();
    await app.getByRole('switch', { name: 'הצגת הדף כמו בהדפסה' }).tap();
    await expect(app.locator('.page')).toHaveCount(3);
    await app.getByRole('switch', { name: 'הצגת הדף כמו בהדפסה' }).tap();
    await expect(app.locator('.page')).toHaveCount(1);
    await app.getByRole('button', { name: 'השירים שלי' }).tap();
    await app.getByRole('button', { name: 'שיר חדש' }).tap();
    await expect(app.locator('.songs')).toHaveCount(0);
    await expect(app.locator('.block.title')).toHaveText('');
  });
});
