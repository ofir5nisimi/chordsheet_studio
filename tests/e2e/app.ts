import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, type Locator, type Page } from '@playwright/test';

/** Serves the built app straight from dist, so no server has to run during the tests. */
const ORIGIN = 'http://localhost:5999';
const BASE = '/chordsheet_studio/';
const DIST = path.resolve(import.meta.dirname, '../../dist');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };

interface TestLine {
  text: string;
  kind?: 'lyric' | 'section';
  columnBreak?: boolean;
  spacing?: number;
  chords?: { at: number; symbol: string; dx?: number }[];
}
export interface TestSong {
  title?: string;
  artist?: string;
  lines: (string | TestLine)[];
  settings?: Record<string, unknown>;
}

export function songFile({ title = '', artist = '', lines, settings }: TestSong): string {
  let n = 0;
  const text = (s: string, marks?: unknown[]) => ({ type: 'text', text: s, ...(marks && { marks }) });
  const block = (type: string, s: string) => ({ type, ...(s && { content: [text(s)] }) });
  return JSON.stringify({
    format: 'chordsheet-studio',
    version: 2,
    song: {
      type: 'doc',
      attrs: { dir: 'rtl', columns: 2, fontSize: 14, separators: true, transpose: 0, ...settings },
      content: [
        block('title', title),
        block('artist', artist),
        ...lines.map((l) => {
          const line = typeof l === 'string' ? { text: l } : l;
          const content: unknown[] = [];
          let from = 0;
          for (const c of (line as TestLine).chords ?? []) {
            if (c.at > from) content.push(text(line.text.slice(from, c.at)));
            content.push(text(line.text[c.at], [{ type: 'chord', attrs: { id: `t${n++}`, symbol: c.symbol, dx: c.dx ?? 0 } }]));
            from = c.at + 1;
          }
          if (from < line.text.length) content.push(text(line.text.slice(from)));
          return { type: 'line', attrs: { kind: (line as TestLine).kind ?? 'lyric', columnBreak: (line as TestLine).columnBreak ?? false, spacing: (line as TestLine).spacing ?? 0 }, ...(content.length && { content }) };
        }),
      ],
    },
  });
}

export const test = base.extend<{ app: Page }>({
  app: async ({ page, context }, provide) => {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort();
      const file = path.join(DIST, url.pathname.replace(BASE, '') || 'index.html');
      return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file)] }) : route.fulfill({ status: 404 });
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(ORIGIN + BASE);
    await page.locator('.ProseMirror').waitFor();
    await provide(page);
    if (errors.length) throw new Error('Page errors: ' + errors.join('\n'));
  },
});

export async function openFile(page: Page, content: string) {
  await page.setInputFiles('input[type=file]', { name: 'song.json', mimeType: 'application/json', buffer: Buffer.from(content) });
  await page.waitForTimeout(80);
}
export const openSong = (page: Page, song: TestSong) => openFile(page, songFile(song));

export const line = (page: Page, i: number) => page.locator('.block.line').nth(i);
export const chord = (page: Page, i: number) => page.locator('.chord-label').nth(i);

export async function centerX(l: Locator) {
  const b = (await l.boundingBox())!;
  return b.x + b.width / 2;
}

/** Screen boxes of the letters in a line. */
export const letters = (l: Locator) =>
  l.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out: { ch: string; x: number; y: number; left: number; right: number }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      for (let i = 0; i < node.length; i++) {
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const b = r.getBoundingClientRect();
        out.push({ ch: node.data[i], x: b.x + b.width / 2, y: b.y + b.height / 2, left: b.left, right: b.right });
      }
    }
    return out;
  });

export async function addChord(page: Page, x: number, y: number, name: string) {
  await page.mouse.click(x, y);
  await page.locator('.picker input').fill(name);
  await page.keyboard.press('Enter');
}

export interface PdfItem { s: string; x: number; y: number; w: number }
/** Text of a PDF, with positions in page pixels. */
export async function pdfItems(data: Uint8Array): Promise<PdfItem[][]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  const k = 96 / 72;
  const pages: PdfItem[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const height = page.view[3];
    const { items } = await page.getTextContent();
    pages.push(items.flatMap((it) => ('str' in it && it.str.trim() ? [{ s: it.str, x: it.transform[4] * k, y: (height - it.transform[5]) * k, w: it.width * k }] : [])));
  }
  return pages;
}
export { expect } from '@playwright/test';
