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
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('large letters in one column, chords above their words, nothing wider than the screen', async ({ app }) => {
    await openSong(app, SONG);
    const all = await letters(line(app, 1));
    const c = (await chord(app, 0).boundingBox())!;
    expect(c.y + c.height / 2).toBeLessThan(all[0].y - 14);
    for (const [i, at] of [0, 15].entries()) expect(Math.abs((await centerX(chord(app, i))) - all[at].x)).toBeLessThan(0.6);
    expect(await line(app, 1).evaluate((e) => e.getBoundingClientRect().height / (e as HTMLElement).offsetHeight * parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(18, 0);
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
    const scrolled = () => app.locator('.stage').evaluate((e) => e.scrollTop);
    await app.locator('.stage').evaluate((e) => e.scrollTo(0, 1500));
    const fromPhone = { print: await print(app), pdf: await pdfItems(await download(app, 'שמירת PDF')) };
    // Back in one column afterwards.
    expect(await app.locator('.page.plain').count()).toBe(1);
    await expect.poll(scrolled).toBe(1500);
    await app.setViewportSize({ width: 1480, height: 1000 });
    await expect(app.locator('.topbar')).toBeVisible();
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
