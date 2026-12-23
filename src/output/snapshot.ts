import { PAGE_H } from '../editor/flow';
import { clusters, type Cluster } from '../editor/measure';
import { PAGE_GAP, pageTop } from '../editor/SheetEditor';

/** One drawn row of text, copied from the screen. Positions are page pixels from the page's top left. */
export interface TextRun {
  text: string;
  letters: { text: string; left: number; right: number }[];
  left: number;
  right: number;
  top: number;
  height: number;
  /** Distance from top to the line the letters stand on. */
  ascent: number;
  size: number;
  bold: boolean;
  color: string;
  dir: 'rtl' | 'ltr';
  /** Extra space after every letter. */
  spacing: number;
}

export interface Rule {
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
}

export interface PageSnapshot {
  runs: TextRun[];
  rules: Rule[];
}

/** Reads the finished pages off the screen, so print and PDF cannot differ from it. */
export function snapshotPages(sheet: HTMLElement, scale: number): PageSnapshot[] {
  const origin = sheet.getBoundingClientRect();
  const toX = (v: number) => (v - origin.left) / scale;
  const toY = (v: number) => (v - origin.top) / scale;
  const count = sheet.querySelectorAll('.page').length;
  const pages: PageSnapshot[] = Array.from({ length: count }, () => ({ runs: [], rules: [] }));
  const pageOf = (y: number) => Math.min(count - 1, Math.max(0, Math.floor((y + PAGE_GAP / 2) / (PAGE_H + PAGE_GAP))));

  const ascents = new Map<string, number>();
  const ascentOf = (size: number, bold: boolean) => {
    const key = `${size}/${bold}`;
    let ascent = ascents.get(key);
    if (ascent === undefined) {
      const probe = document.createElement('div');
      probe.className = 'ascent-probe';
      probe.style.cssText = `position:absolute;visibility:hidden;font-size:${size}px;font-weight:${bold ? 700 : 400};line-height:normal`;
      probe.innerHTML = 'x<span style="display:inline-block;width:1px;height:0"></span>';
      sheet.append(probe);
      ascent = (probe.querySelector('span')!.getBoundingClientRect().bottom - clusters(probe)[0].rect.top) / scale;
      probe.remove();
      ascents.set(key, ascent);
    }
    return ascent;
  };

  for (const el of sheet.querySelectorAll<HTMLElement>('.block, .chord-label, .capo')) {
    if (el.closest('[data-screen-only]')) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 600;
    let row: Cluster[] = [];
    const flush = () => {
      while (row.length && !row[row.length - 1].text.trim()) row.pop();
      if (!row.length) return;
      const top = toY(row[0].rect.top);
      const page = pageOf(top);
      const letters = row.map((c) => ({ text: c.text, left: toX(c.rect.left), right: toX(c.rect.right) }));
      pages[page].runs.push({
        text: row.map((c) => c.text).join(''),
        letters,
        left: Math.min(...letters.map((l) => l.left)),
        right: Math.max(...letters.map((l) => l.right)),
        top: top - pageTop(page),
        height: row[0].rect.height / scale,
        ascent: ascentOf(size, bold),
        size,
        bold,
        color: style.color,
        dir: style.direction as 'rtl' | 'ltr',
        spacing: parseFloat(style.letterSpacing) || 0,
      });
      row = [];
    };
    for (const c of clusters(el)) {
      if (row.length && Math.abs(c.rect.top - row[0].rect.top) > c.rect.height / 2) flush();
      row.push(c);
    }
    flush();
  }

  for (const el of sheet.querySelectorAll<HTMLElement>('.rule')) {
    const r = el.getBoundingClientRect();
    const top = toY(r.top);
    const page = pageOf(top);
    pages[page].rules.push({ left: toX(r.left), top: top - pageTop(page), width: r.width / scale, height: r.height / scale, color: getComputedStyle(el).backgroundColor });
  }
  return pages;
}
