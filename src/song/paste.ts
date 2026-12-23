import { normalizeChord, parseChord, songUsesFlats, transposeChord } from '../music/chord';
import { sectionName, type Direction, type NewLine } from './schema';

/** Reads songs that were copied from a web page, a message or a document, and finds the chords in them. */
export interface PastedSong {
  title: string;
  artist: string;
  capo: number;
  dir: Direction;
  lines: NewLine[];
  /** How many chords were found. */
  chords: number;
}

/** Width of a piece of text where it was copied from. Counting letters is right for fixed-width text. */
export type Measure = (text: string) => number;

interface Token {
  text: string;
  at: number;
  /** Letters it took in the row, before its spelling was tidied. */
  width: number;
}

const HEBREW = /[\u05D0-\u05EA]/;
const NAMES =
  'פתיחה|אינטרו|intro|בית|verse|טרום[ -]?פזמון|קדם[ -]?פזמון|פרה[ -]?פזמון|pre[ -]?chorus|פזמון|chorus|refrain|hook|גשר|ברידג[\'׳]?|bridge|סולו|solo|מעבר|interlude|instrumental|סיום|אאוטרו|outro|ending|coda|tag';
const SECTION = new RegExp(`^((?:${NAMES})(?:\\s*(?:\\d{1,2}|[א-ת]['׳]))?(?:\\s*\\(?[x×]\\s?\\d\\)?)?)\\s*(:?)\\s*(.*)$`, 'i');
const HEADER = [/^אקורדים\s+לשיר\s+(.+)\s+של\s+(.+)$/, /^(.+?)\s+(?:guitar\s+|ukulele\s+|piano\s+)?(?:chords|tabs?)\s+by\s+(.+)$/i];
const CAPO = /(?:^|[\s({[])(?:capo|קאפו)\s*[:=]?\s*(?:on|at|fret|בסריג|סריג|שריג)?\s*(\d{1,2})/i;
/** What else may stand in a row of chords: bar lines, repeats, dashes. */
const FILLER = /^(?:[|‖:%/\-–—.,()]+|\(?[x×]\d+\)?|\(?\d+[x×]\)?|n\.?c\.?)$/i;

/** Stricter than what can be typed by hand: words such as "Go" or "a" are not chords here. */
function asChord(text: string): string | null {
  const bare = text.replace(/^[([]+|[)\]*,.]+$/g, '').replace(/^(.*\([^)]*)$/, '$1)');
  if (!/^[A-G]/.test(bare) || bare.length > 12 || HEBREW.test(bare) || /^[A-G]o$/.test(bare) || !parseChord(bare)) return null;
  return normalizeChord(bare);
}

/** The chords of a row that has nothing else in it. Null for a row of words. */
function chordRow(row: string): Token[] | null {
  const tokens: Token[] = [];
  let found = false;
  for (const m of row.matchAll(/\S+/g)) {
    let at = m.index;
    // "|Am|" and "Am-G" are written without spaces.
    for (const part of asChord(m[0]) ? [m[0]] : m[0].split(/([|‖]+|[-–—,](?=[A-G]))/)) {
      if (part) {
        const chord = asChord(part);
        if (!chord && !FILLER.test(part)) return null;
        if (chord) found = true;
        if (chord || !/^[-–—.,:]+$/.test(part)) tokens.push({ text: chord ?? part, at, width: part.length });
      }
      at += part.length;
    }
  }
  return found ? tokens : null;
}

/** Spaces are narrow, so a row of chords alone gets as many as its symbols need. */
const SPACE = 0.23;
const widthOf = (symbol: string) => symbol.length * 0.6;

function chordsAlone(symbols: string[]): NewLine {
  const chords: NonNullable<NewLine['chords']> = [];
  let end = 0;
  for (const symbol of symbols) {
    const at = Math.ceil((end + widthOf(symbol) / 2) / SPACE);
    chords.push({ at, symbol });
    end = at * SPACE + widthOf(symbol) / 2 + 0.9;
  }
  return { text: ' '.repeat((chords[chords.length - 1]?.at ?? -1) + 1), chords };
}

/** Distance of a chord's middle from the side where the words start. */
function middleOf({ at, width }: Token, row: string, dir: Direction, padded: boolean, measure: Measure): number {
  const half = measure(row.slice(at, at + width)) / 2;
  if (dir === 'ltr') return measure(row.slice(0, at)) + half;
  // Web pages draw the row from left to right against the right side, with spaces on both sides of the chords.
  if (padded) return measure(row.slice(at + width)) + half;
  // In a right-to-left text the first spaces are on the right, and the chords after them still go from left to right.
  const first = row.search(/\S/);
  return measure(row.slice(0, first)) + measure(row.slice(at + width)) + half;
}

function placeChords(tokens: Token[], row: string, words: string, dir: Direction, padded: boolean, measure: Measure): NewLine {
  let text = words.trimEnd();
  const total = measure(text);
  const spots = tokens.map((t) => ({ symbol: t.text, x: middleOf(t, row, dir, padded, measure) })).sort((a, b) => a.x - b.x);
  const taken = new Set<number>();
  const chords: NonNullable<NewLine['chords']> = [];
  let end = -Infinity;
  for (const { symbol, x } of spots) {
    let at: number;
    if (x <= total) {
      at = 0;
      while (at < text.length - 1 && measure(text.slice(0, at + 1)) < x) at++;
    } else {
      // Past the last word. The row was drawn with wider spaces than the page has.
      const past = ((x - total) / measure('n')) * 0.55;
      at = Math.max(words.trimEnd().length + Math.floor(past / SPACE), end + Math.ceil((widthOf(symbol) / 2 + 0.6) / SPACE));
    }
    while (taken.has(at)) at++;
    taken.add(at);
    if (at >= text.length) text = text.padEnd(at + 1);
    chords.push({ at, symbol });
    end = at + Math.ceil(widthOf(symbol) / 2 / SPACE);
  }
  return { text, chords };
}

/** "[Am]Hello [G]world". Null when the line has no chords inside it. */
function inlineChords(row: string): NewLine | null {
  let text = '';
  let from = 0;
  const chords: { at: number; symbol: string }[] = [];
  for (const m of row.matchAll(/\[([^[\]\s]{1,12})\]/g)) {
    const symbol = asChord(m[1]);
    if (!symbol) continue;
    text += row.slice(from, m.index);
    from = m.index + m[0].length;
    chords.push({ at: Math.max(text.length, (chords[chords.length - 1]?.at ?? -1) + 1), symbol });
  }
  if (!chords.length) return null;
  text += row.slice(from);
  if (!text.trim()) return chordsAlone(chords.map((c) => c.symbol));
  return { text: text.trimEnd().padEnd(chords[chords.length - 1].at + 1), chords };
}

function section(row: string): { name: string; rest: string } | null {
  const inBrackets = sectionName(row);
  if (inBrackets && !asChord(inBrackets)) return { name: inBrackets, rest: '' };
  const m = SECTION.exec(row.trim());
  return m && (!m[3] || (m[2] && chordRow(m[3]))) ? { name: m[1], rest: m[3] } : null;
}

export const textRows = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\t/g, '    ')
    .replace(/\n+$/, '')
    .split('\n');

/** Null when the text has no chords, so that plain words are pasted as they are. */
export function readSongText(source: string, measure: Measure = (s) => s.length): PastedSong | null {
  let rows = textRows(source);
  let title = '';
  let artist = '';
  let capo = 0;

  rows = rows.filter((row) => {
    const directive = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(row);
    const found = CAPO.exec(row);
    if (found && row.trim().length < 40 && Number(found[1]) < 12) {
      capo ||= Number(found[1]);
      return false;
    }
    if (!directive) return true;
    const [, name, value = ''] = directive;
    if (/^(?:title|t)$/i.test(name)) title ||= value;
    if (/^(?:artist|subtitle|st)$/i.test(name)) artist ||= value;
    return /^(?:comment|c|start_of_chorus|soc|start_of_verse|sov|start_of_bridge|sob)$/i.test(name);
  });
  rows = rows.map((row) => {
    const d = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(row);
    if (!d) return row;
    const known = { c: 'Chorus', v: 'Verse', b: 'Bridge' }[d[1].replace(/^(?:start_of_|so)/i, '')[0].toLowerCase() as 'c' | 'v' | 'b'];
    return `[${d[2] || known || d[1]}]`;
  });

  const isMusic = (row: string) => chordRow(row) !== null || inlineChords(row) !== null;
  if (!rows.some(isMusic)) return null;

  // A whole page was copied: what is between its heading and the song is buttons and menus.
  for (const [i, row] of rows.entries()) {
    const m = HEADER.map((h) => h.exec(row.trim())).find(Boolean);
    if (!m) continue;
    title ||= m[1].trim();
    artist ||= m[2].trim();
    const start = rows.findIndex((r, n) => n > i && (isMusic(r) || section(r)));
    if (start > 0) rows = rows.slice(start);
    break;
  }

  const words = rows.filter((r) => r.trim() && !chordRow(r)).map((r) => r.replace(/\[[^\]]*\]/g, ''));
  const hebrew = words.filter((r) => HEBREW.test(r)).length;
  const dir: Direction = hebrew * 2 >= Math.max(1, words.length) ? 'rtl' : 'ltr';
  const padded = rows.some((r) => /\S\s+$/.test(r) && chordRow(r));

  const lines: NewLine[] = [];
  const alone = (row: string) => chordsAlone(chordRow(row)!.sort((a, b) => (dir === 'rtl' ? b.at - a.at : a.at - b.at)).map((c) => c.text));
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const heading = section(row);
    if (heading) {
      lines.push({ text: heading.name, kind: 'section' });
      if (heading.rest) lines.push(alone(heading.rest));
      continue;
    }
    const chords = chordRow(row);
    if (!chords) {
      lines.push(inlineChords(row) ?? { text: row.trimEnd() });
      continue;
    }
    const below = rows[i + 1];
    if (below?.trim() && !chordRow(below) && !section(below) && !inlineChords(below)) {
      lines.push(placeChords(chords, row, below, dir, padded, measure));
      i++;
    } else lines.push(alone(row));
  }
  while (lines.length > 1 && !lines[0].text && !lines[0].chords) lines.shift();
  while (lines.length > 1 && !lines[lines.length - 1].text && !lines[lines.length - 1].chords) lines.pop();
  return { title, artist, capo, dir, lines, chords: lines.reduce((n, l) => n + (l.chords?.filter((c) => parseChord(c.symbol)).length ?? 0), 0) };
}

/**
 * Songs keep the chords that are heard. `shift` is how far the page shows them from that: transposing up, a capo down.
 * This turns chords as they are shown into the ones to keep.
 */
export function toHeard(lines: NewLine[], shift: number, others: string[] = []): NewLine[] {
  if (!shift) return lines;
  const flats = songUsesFlats(others.length ? others : lines.flatMap((l) => l.chords?.map((c) => c.symbol) ?? []), others.length ? 0 : -shift);
  return lines.map((l) => (l.chords ? { ...l, chords: l.chords.map((c) => ({ ...c, symbol: transposeChord(c.symbol, -shift, flats) })) } : l));
}

/** Text from a document is not drawn with fixed-width letters. Then the font it had tells where the chords were. */
export function measureOf(html: string): Measure | undefined {
  if (!html) return undefined;
  const page = new DOMParser().parseFromString(html, 'text/html');
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const row = walker.currentNode.nodeValue ?? '';
    if (!row.trim() || !chordRow(row)) continue;
    const el = walker.currentNode.parentElement!;
    const font = el.closest<HTMLElement>('[style*="font-family"]')?.style.fontFamily;
    if (!font || el.closest('pre, code, tt') || /mono|courier|consol|menlo|typewriter/i.test(font)) return undefined;
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `16px ${font}`;
    return (text) => ctx.measureText(text).width;
  }
  return undefined;
}
