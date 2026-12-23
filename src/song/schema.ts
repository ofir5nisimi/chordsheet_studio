import { Schema, type Node } from 'prosemirror-model';

export type Direction = 'rtl' | 'ltr';
export type LineKind = 'lyric' | 'section';

export interface SongSettings {
  dir: Direction;
  columns: number;
  fontSize: number;
  separators: boolean;
  transpose: number;
  /** Fret of the capo, 0 for none. The page shows the chords that are played, which are this much lower than heard. */
  capo: number;
  /** How fast the song rolls on the play screen. */
  speed: number;
}

/** Widest space that can be added between the letters of a line, in ems. */
export const SPACING_MAX = 1;
export const FONT_MIN = 9;
export const FONT_MAX = 24;
export const DEFAULTS: SongSettings = { dir: 'rtl', columns: 2, fontSize: 14, separators: true, transpose: 0, capo: 0, speed: 5 };
export const SPEED_MAX = 20;
export const CAPO_MAX = 11;

/** How far the chords on the page are from the ones that are stored. */
export const shiftOf = ({ transpose, capo }: SongSettings) => transpose - capo;

const oneOf = (...allowed: unknown[]) => (value: unknown) => {
  if (!allowed.includes(value)) throw new RangeError(`Unexpected value ${String(value)}`);
};
const within = (min: number, max: number) => (value: unknown) => {
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw new RangeError(`Unexpected value ${String(value)}`);
};

/**
 * One song is one continuous text. Columns and pages are never stored: they are the result of layout.
 * A chord is a mark on the letter it belongs to, so it follows that letter through every edit, undo and paste.
 */
export const schema = new Schema({
  nodes: {
    doc: {
      content: 'title artist line+',
      attrs: {
        dir: { default: DEFAULTS.dir, validate: oneOf('rtl', 'ltr') },
        columns: { default: DEFAULTS.columns, validate: oneOf(1, 2, 3) },
        fontSize: { default: DEFAULTS.fontSize, validate: within(FONT_MIN, FONT_MAX) },
        separators: { default: DEFAULTS.separators, validate: 'boolean' },
        transpose: { default: DEFAULTS.transpose, validate: within(-11, 11) },
        capo: { default: DEFAULTS.capo, validate: within(0, CAPO_MAX) },
        speed: { default: DEFAULTS.speed, validate: within(1, SPEED_MAX) },
      },
    },
    title: {
      content: 'text*',
      marks: '',
      defining: true,
      parseDOM: [{ tag: 'h1[data-cs]' }],
      toDOM: () => ['h1', { 'data-cs': '' }, 0],
    },
    artist: {
      content: 'text*',
      marks: '',
      defining: true,
      parseDOM: [{ tag: 'h2[data-cs]' }],
      toDOM: () => ['h2', { 'data-cs': '' }, 0],
    },
    line: {
      content: 'text*',
      marks: 'chord',
      attrs: {
        kind: { default: 'lyric', validate: oneOf('lyric', 'section') },
        columnBreak: { default: false, validate: 'boolean' },
        /** The column the break was meant to reach, counted from 0 over all pages. 0 when it is not known. */
        breakColumn: { default: 0, validate: within(0, 10_000) },
        /** Extra space after every letter, in ems, to make room for many chords. */
        spacing: { default: 0, validate: within(0, SPACING_MAX) },
      },
      parseDOM: [
        {
          tag: 'p[data-cs]',
          getAttrs: (el) => ({ kind: el.dataset.kind === 'section' ? 'section' : 'lyric', columnBreak: el.dataset.break === 'true', spacing: Math.min(SPACING_MAX, Math.max(0, Number(el.dataset.spacing) || 0)) }),
        },
      ],
      toDOM: (n) => ['p', { 'data-cs': '', 'data-kind': n.attrs.kind, 'data-break': String(n.attrs.columnBreak), 'data-spacing': String(n.attrs.spacing) }, 0],
    },
    text: {},
  },
  marks: {
    chord: {
      attrs: {
        id: { validate: 'string' },
        symbol: { validate: 'string' },
        /** Distance from the letter's centre, in ems, so it scales with the font. Positive is to the right. */
        dx: { default: 0, validate: 'number' },
      },
      inclusive: false,
      parseDOM: [
        {
          tag: 'span[data-chord]',
          getAttrs: (el) => ({ id: newId(), symbol: el.dataset.chord ?? '', dx: Number(el.dataset.dx) || 0 }),
        },
      ],
      toDOM: (m) => ['span', { 'data-chord': m.attrs.symbol, 'data-dx': String(m.attrs.dx) }, 0],
    },
  },
});

export const { title: titleType, artist: artistType, line: lineType } = schema.nodes;
export const chordType = schema.marks.chord;

export const newId = () => Math.random().toString(36).slice(2, 10);

export interface NewLine {
  text: string;
  kind?: LineKind;
  columnBreak?: boolean;
  /** Chords by index into the text. */
  chords?: { at: number; symbol: string; dx?: number }[];
}

export function makeLine({ text, kind = 'lyric', columnBreak = false, chords = [] }: NewLine): Node {
  const parts: Node[] = [];
  let from = 0;
  for (const c of [...chords].sort((a, b) => a.at - b.at)) {
    if (c.at < from || c.at >= text.length) continue;
    if (c.at > from) parts.push(schema.text(text.slice(from, c.at)));
    parts.push(schema.text(text.slice(c.at, c.at + 1), [chordType.create({ id: newId(), symbol: c.symbol, dx: c.dx ?? 0 })]));
    from = c.at + 1;
  }
  if (from < text.length) parts.push(schema.text(text.slice(from)));
  return lineType.create({ kind, columnBreak }, parts);
}

export function makeSong(o: { title?: string; artist?: string; lines?: NewLine[]; settings?: Partial<SongSettings> } = {}): Node {
  const text = (s?: string) => (s ? schema.text(s) : null);
  return schema.nodes.doc.createChecked({ ...DEFAULTS, ...o.settings }, [
    titleType.create(null, text(o.title)),
    artistType.create(null, text(o.artist)),
    ...(o.lines?.length ? o.lines : [{ text: '' }]).map(makeLine),
  ]);
}

/** Turns stored JSON back into a song. Throws when it is not a valid song. */
export function readSong(json: unknown): Node {
  const doc = schema.nodeFromJSON(json);
  if (doc.type !== schema.topNodeType) throw new RangeError('Not a song');
  doc.check();
  return doc;
}

export const settingsOf = (doc: Node) => doc.attrs as SongSettings;

/** The section name when a line is written as [Name]. */
export const sectionName = (text: string) => /^\s*\[([^\]]+)\]\s*$/.exec(text)?.[1].trim() ?? null;
