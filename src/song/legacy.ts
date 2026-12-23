import type { Node } from 'prosemirror-model';
import { makeSong, sectionName, type NewLine } from './schema';

/** Files made by the first version of the app. */
interface LegacyChord {
  chordSymbol: string;
  lineIndex: number;
  charIndex: number;
  offsetX?: number;
}

type Measure = (text: string) => number;

export const isLegacy = (json: unknown): json is Record<string, unknown> =>
  typeof json === 'object' && json !== null && 'leftColumnText' in json;

function arial(fontSize: number): Measure {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${fontSize}px Arial`;
  return (text) => ctx.measureText(text).width;
}

/** The old app drew chords at a guessed position, so find the letter that was really under each one. */
function convertLine(text: string, chords: LegacyChord[], fontSize: number, measure: Measure, columnBreak: boolean): NewLine {
  const name = sectionName(text);
  if (name && !chords.length) return { text: name, kind: 'section', columnBreak };
  const taken = new Set<number>();
  const placed: { at: number; symbol: string }[] = [];
  const space = measure(' ') || fontSize / 4;
  const spots = chords
    .map((c) => ({ symbol: String(c.chordSymbol).replace('→', '-'), x: Number(c.charIndex) * fontSize * 0.6 + (Number(c.offsetX) || 0) - 4 }))
    .sort((a, b) => a.x - b.x);
  for (const { symbol, x } of spots) {
    const end = measure(text);
    if (x > end) text += ' '.repeat(Math.min(200, Math.ceil((x - end) / space)));
    if (!text) text = ' ';
    let best = -1;
    let distance = Infinity;
    for (let i = 0; i < text.length; i++) {
      const d = Math.abs((measure(text.slice(0, i)) + measure(text.slice(0, i + 1))) / 2 - x);
      if (d < distance && !taken.has(i)) [best, distance] = [i, d];
    }
    if (best < 0) best = (text += ' ').length - 1;
    taken.add(best);
    placed.push({ at: best, symbol });
  }
  return { text, chords: placed, columnBreak };
}

export function convertLegacy(json: Record<string, unknown>, measureFor: (fontSize: number) => Measure = arial): Node {
  const dir = json.direction === 'rtl' ? 'rtl' : 'ltr';
  const fontSize = Math.min(20, Math.max(10, Number(json.fontSize) || 14));
  const measure = measureFor(fontSize);
  const order = dir === 'rtl' ? ['right', 'middle', 'left'] : ['left', 'middle', 'right'];
  const lines: NewLine[] = [];
  for (const side of order) {
    const text = String(json[`${side}ColumnText`] ?? '');
    const chords = (Array.isArray(json[`${side}ColumnChords`]) ? json[`${side}ColumnChords`] : []) as LegacyChord[];
    if (!text.trim() && !chords.length) continue;
    const rows = text.replace(/\s+$/, '').split('\n');
    const last = Math.max(rows.length - 1, ...chords.map((c) => Number(c.lineIndex) || 0));
    for (let i = 0; i <= last; i++) {
      lines.push(convertLine(rows[i] ?? '', chords.filter((c) => c.lineIndex === i), fontSize, measure, i === 0 && lines.length > 0));
    }
  }
  return makeSong({ title: String(json.title ?? ''), lines, settings: { dir, fontSize, columns: json.columnCount === 3 ? 3 : 2 } });
}
