import { describe, expect, it } from 'vitest';
import { columnLeft, columnWidth, flow, MARGIN, PAGE_H, PAGE_W } from '../../src/editor/flow';

const row = (height = 40, extra = {}) => ({ height, columnBreak: false, keepWithNext: false, ...extra });
const rows = (n: number, height = 40) => Array.from({ length: n }, () => row(height));

describe('page flow', () => {
  it('fills a column, then the next, then a new page, and never passes the page end', () => {
    const items = rows(120);
    const { slots, pages } = flow(items, 2, 70);
    expect(pages).toBe(3);
    slots.forEach((s, i) => {
      expect(s.y + items[i].height).toBeLessThanOrEqual(PAGE_H - MARGIN + 0.02);
      if (i) expect(s.page * 2 + s.column - slots[i - 1].page * 2 - slots[i - 1].column).toBeGreaterThanOrEqual(0);
    });
    // A column only ends when the next line really has no room.
    slots.forEach((s, i) => {
      const next = slots[i + 1];
      if (next && (next.column !== s.column || next.page !== s.page)) expect(s.y + 80).toBeGreaterThan(PAGE_H - MARGIN);
    });
  });
  it('starts later pages at the top margin, without the title space', () => expect(flow(rows(60), 1, 70).slots.find((s) => s.page === 1)?.y).toBe(MARGIN));
  it('moves a section name together with the line after it', () => {
    const items = rows(24);
    const last = flow(items, 2, 70).slots.filter((s) => s.column === 0).length - 1;
    items[last] = row(20, { keepWithNext: true });
    items[last + 1] = row(60);
    expect(flow(items, 2, 70).slots[last].column).toBe(1);
  });
  it('honours a forced column break', () => expect(flow([row(), row(40, { columnBreak: true })], 2, 70).slots[1]).toMatchObject({ page: 0, column: 1 }));
  it('puts overflow and the section after it in the same column', () => {
    // 22 rows fit in the first column. The break was made when everything before it still fitted.
    const fit = flow(rows(60), 3, 70).slots.filter((s) => s.column === 0 && s.page === 0).length;
    const song = (before: number, extra = {}) => flow([...rows(before), row(40, { columnBreak: true, gap: 20, ...extra }), ...rows(3)], 3, 70).slots;
    expect(song(fit - 2)[fit - 2]).toMatchObject({ column: 1, y: MARGIN + 70 });
    expect(song(fit)[fit]).toMatchObject({ column: 1, y: MARGIN + 70 });
    expect(song(fit + 2)[fit + 2]).toMatchObject({ column: 1, y: MARGIN + 70 + 2 * 40 + 20 });
    // Made on purpose for the third column, after text that had run over into the second.
    expect(song(fit + 2, { breakColumn: 2 })[fit + 2]).toMatchObject({ column: 2, y: MARGIN + 70 });
  });
  it('two breaks in a row still give two columns', () => {
    const b = { columnBreak: true, breakColumn: 1 };
    expect(flow([row(), row(40, b), row(), row(40, b)], 3, 70).slots.map((s) => s.column)).toEqual([0, 1, 1, 2]);
  });
  it('does not loop on a line taller than the page', () => expect(flow([row(), row(3000), row()], 1, 70).pages).toBe(3));
});

it('columns fill the paper between the margins', () => {
  for (const n of [1, 2, 3]) {
    expect(columnLeft(0, n, 'ltr')).toBeCloseTo(MARGIN);
    expect(columnLeft(0, n, 'rtl') + columnWidth(n)).toBeCloseTo(PAGE_W - MARGIN);
  }
});
