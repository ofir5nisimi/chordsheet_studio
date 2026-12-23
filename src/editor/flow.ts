/** Page geometry in CSS pixels, and the one function that decides where every line goes. */

const MM = 96 / 25.4;
export const PAGE_W = 210 * MM;
export const PAGE_H = 297 * MM;
export const MARGIN = 14 * MM;
export const COLUMN_GAP = 10 * MM;

export interface FlowItem {
  height: number;
  columnBreak: boolean;
  /** The column the break was meant to reach, counted from 0 over all pages. 0 when it is not known. */
  breakColumn?: number;
  /** Space above, when the break is not needed and the line goes on below other text. */
  gap?: number;
  /** Must not be the last thing in a column, such as a section name. */
  keepWithNext: boolean;
}

export interface Slot {
  page: number;
  column: number;
  y: number;
}

/**
 * A forced break starts the next column. Only when the text before it already ran over into the column it was
 * meant for, the line goes on below that text, so the overflow does not get a column of its own.
 */
export function flow(items: FlowItem[], columns: number, headerHeight: number): { slots: Slot[]; pages: number } {
  const bottom = PAGE_H - MARGIN;
  const topOf = (page: number) => MARGIN + (page === 0 ? headerHeight : 0);
  const slots: Slot[] = [];
  let page = 0;
  let column = 0;
  let y = topOf(0);
  let breaks = 0;
  let ranOver = false;

  items.forEach((item, i) => {
    if (item.columnBreak) breaks++;
    const arrived = item.columnBreak && ranOver && page * columns + column >= (item.breakColumn || breaks);
    const gap = arrived && y !== topOf(page) ? (item.gap ?? 0) : 0;
    let needed = gap + item.height;
    for (let j = i; items[j].keepWithNext && j + 1 < items.length && !items[j + 1].columnBreak; j++) needed += items[j + 1].height;
    const atTop = y === topOf(page);
    const room = bottom - y + 0.01;
    // A group that is taller than a whole column cannot be kept together, so only its first line counts.
    const fits = needed <= room || (needed > bottom - MARGIN && gap + item.height <= room);
    const forced = item.columnBreak && !arrived;
    if (!atTop && (forced || !fits)) {
      column++;
      if (column === columns) {
        column = 0;
        page++;
      }
      y = topOf(page);
      ranOver = !forced;
    } else y += gap;
    slots.push({ page, column, y });
    y += item.height;
  });
  return { slots, pages: page + 1 };
}

export const columnWidth = (columns: number) => (PAGE_W - 2 * MARGIN - (columns - 1) * COLUMN_GAP) / columns;

/** Left edge of a column. The first column is on the right for right-to-left songs. */
export function columnLeft(column: number, columns: number, dir: 'rtl' | 'ltr'): number {
  const visual = dir === 'rtl' ? columns - 1 - column : column;
  return MARGIN + visual * (columnWidth(columns) + COLUMN_GAP);
}
