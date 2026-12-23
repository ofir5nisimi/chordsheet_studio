import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, letters, line, openSong, pdfItems, test, type PdfItem } from './app';

const VERSE = 'אוויר הרים צלול כיין וריח אורנים';
const PAGE_H = (297 * 96) / 25.4;
const MARGIN = (14 * 96) / 25.4;
const songLines = (n: number, chords = true, spaced = false) =>
  Array.from({ length: n }, (_, i) => (spaced && i === 4 ? { text: 'מי רופא לשבורי לב', spacing: 0.3, chords: [{ at: 0, symbol: 'Am' }, { at: 9, symbol: 'G' }] } : i % 9 === 0 ? { text: `בית ${i / 9 + 1}`, kind: 'section' as const } : { text: `${VERSE} ${i}`, chords: chords ? [{ at: 2, symbol: 'Am' }, { at: 17, symbol: 'F♯m7' }] : [] }));

interface Row { page: number; column: number; left: number; right: number; y: number }

/** Every row of words and chords on screen, in page pixels. */
const screenRows = (page: Page) =>
  page.evaluate((pageH) => {
    const sheet = document.querySelector('.sheet')!.getBoundingClientRect();
    const rows: { page: number; column: number; left: number; right: number; y: number }[] = [];
    for (const el of document.querySelectorAll('.block.line, .chord-label')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      if (!el.textContent!.trim() || !rects.length) continue;
      const top = rects[0].top - sheet.top;
      const at = Math.floor((top + 14) / (pageH + 28));
      const left = Math.min(...rects.map((r) => r.left)) - sheet.left;
      const right = Math.max(...rects.map((r) => r.right)) - sheet.left - (parseFloat(getComputedStyle(el).letterSpacing) || 0);
      rows.push({ page: at, column: (left + right) / 2 > sheet.width / 2 ? 0 : 1, left, right, y: top - at * (pageH + 28) });
    }
    return rows;
  }, PAGE_H);

function merge(rows: Row[]) {
  const out: Row[] = [];
  for (const r of rows) {
    const same = out.find((o) => o.page === r.page && o.column === r.column && Math.abs(o.y - r.y) < 2);
    if (same) [same.left, same.right] = [Math.min(same.left, r.left), Math.max(same.right, r.right)];
    else out.push({ ...r });
  }
  return out.sort((a, b) => a.page - b.page || a.column - b.column || a.y - b.y);
}

const pdfRows = (pages: PdfItem[][], headerEnd: number) =>
  merge(pages.flatMap((items, page) => items.filter((i) => page > 0 || i.y > headerEnd).map((i) => ({ page, column: i.x + i.w / 2 > 397 ? 0 : 1, left: i.x, right: i.x + i.w, y: i.y }))));

async function savedPdf(app: Page) {
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'שמירת PDF' }).click();
  return readFileSync(await (await download).path());
}

for (const [name, n, settings] of [['one page', 24, {}], ['several pages', 95, {}], ['a line with spaced letters', 20, {}], ['small font', 60, { fontSize: 9.5 }]] as const) {
  test(`screen, print and PDF are the same: ${name}`, async ({ app }) => {
    await openSong(app, { title: 'ירושלים', artist: 'נעמי', lines: songLines(n, true, name.includes('spaced')), settings });
    const screen = merge(await screenRows(app));
    const pageCount = await app.locator('.page').count();
    const [saved, printed] = [await pdfItems(await savedPdf(app)), await pdfItems(await app.pdf({ preferCSSPageSize: true }))];
    for (const [what, pages] of [['saved', saved], ['printed', printed]] as const) {
      expect(pages.length, what).toBe(pageCount);
      const rows = pdfRows(pages, 110);
      expect(rows.length, what).toBe(screen.length);
      // The PDF gives the line letters stand on and the screen gives their top, so compare against the first row.
      rows.forEach((r, i) => {
        expect(Math.abs(r.left - screen[i].left), `${what} left of row ${i}`).toBeLessThan(0.8);
        expect(Math.abs(r.right - screen[i].right), `${what} right of row ${i}`).toBeLessThan(1);
        expect(Math.abs(r.y - screen[i].y - (rows[0].y - screen[0].y)), `${what} height of row ${i}`).toBeLessThan(1.6);
      });
    }
  });
}

test('text goes on to the next column and then to a second page, never past the page end', async ({ app }) => {
  await openSong(app, { title: 'שיר', lines: songLines(80) });
  const rows = await screenRows(app);
  expect(new Set(rows.map((r) => `${r.page}/${r.column}`)).size).toBeGreaterThanOrEqual(3);
  expect(Math.max(...rows.map((r) => r.page))).toBeGreaterThan(0);
  for (const r of rows) {
    expect(r.y).toBeGreaterThan(MARGIN - 3);
    expect(r.y).toBeLessThan(PAGE_H - MARGIN - 10);
  }
});

test('typing at the end of a full column continues in the next one by itself', async ({ app }) => {
  await openSong(app, { lines: Array(20).fill(VERSE) });
  await line(app, 19).click();
  await app.keyboard.press('End');
  let moved = false;
  for (let i = 0; i < 60 && !moved; i++) {
    await app.keyboard.press('Enter');
    await app.keyboard.type('שורה');
    const last = (await app.locator('.block.line').last().boundingBox())!;
    const first = (await line(app, 0).boundingBox())!;
    moved = last.x < first.x - 100;
    if (moved) expect(Math.abs(last.y - first.y)).toBeLessThan(8);
  }
  expect(moved).toBe(true);
  await app.keyboard.type(' ממשיכה');
  await expect(app.locator('.block.line').last()).toHaveText('שורה ממשיכה');
});

test('fit to one page shrinks the font just enough, and undo brings it back', async ({ app }) => {
  await openSong(app, { title: 'שיר', lines: songLines(62) });
  expect(await app.locator('.page').count()).toBeGreaterThan(1);
  await app.getByRole('button', { name: 'התאמה לדף אחד' }).click();
  await expect(app.locator('.page')).toHaveCount(1);
  await app.getByRole('button', { name: 'ביטול', exact: true }).click();
  expect(await app.locator('.page').count()).toBeGreaterThan(1);
});

test('sharp and flat signs come from the bundled font', async ({ app }) => {
  await openSong(app, { lines: [{ text: VERSE, chords: [{ at: 2, symbol: 'F♯' }] }] });
  const width = await app.evaluate(() => {
    const el = document.querySelector('.chord-label')!;
    const range = document.createRange();
    range.setStart(el.firstChild!, 1);
    range.setEnd(el.firstChild!, 2);
    return range.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize);
  });
  expect(width).toBeCloseTo(940 / 2048, 1);
});

test('nothing from the interface is printed', async ({ app }) => {
  await openSong(app, { title: 'כותרת', lines: [VERSE] });
  const [page] = await pdfItems(await app.pdf({ preferCSSPageSize: true }));
  const text = page.map((i) => i.s).join(' ');
  expect(text).toContain('כותרת');
  expect(text).not.toMatch(/PDF|English|אמן/);
  expect((await letters(line(app, 0))).length).toBe(VERSE.length);
});
