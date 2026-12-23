/** Chord symbols: parsing free text, spelling, transposing and suggesting. */

export interface Chord {
  root: string;
  quality: string;
  bass: string | null;
}

const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Keys pressed with a Hebrew keyboard layout, mapped to the Latin letter on the same key. */
const HEBREW_KEYS: Record<string, string> = {
  ש: 'a', נ: 'b', ב: 'c', ג: 'd', ק: 'e', כ: 'f', ע: 'g', י: 'h', ן: 'i', ח: 'j', ל: 'k', ך: 'l', צ: 'm',
  מ: 'n', ם: 'o', פ: 'p', ר: 'r', ד: 's', א: 't', ו: 'u', ה: 'v', ס: 'x', ט: 'y', ז: 'z', '.': '/',
};

const QUALITY =
  /^(?:maj|min|mi|ma|m|M|dim|aug|sus|add|no|omit|alt|\d+|#|b|♯|♭|\+|-|°|o|ø|△|Δ|\(|\)|,|\/(?=\d)|→)*$/;
const SYMBOL = /^([A-Ga-g])(#|b|♯|♭)?(.*?)(?:\/([A-Ga-g])(#|b|♯|♭)?)?$/;

const sign = (s: string | undefined) => (s === '#' ? '♯' : s === 'b' ? '♭' : (s ?? ''));

function tidyQuality(q: string): string {
  return q
    .replace(/△7?|Δ7?/g, 'maj7')
    .replace(/^M(?=\d)/, 'maj')
    .replace(/^M$/, '')
    .replace(/^ma(?=\d)/, 'maj')
    .replace(/^(?:min|mi)/, 'm')
    .replace(/^-/, 'm')
    .replace(/^[°o]/, 'dim')
    .replace(/^m7(?:b|♭)5$/, 'm7♭5')
    .replace(/#(?=\d)/g, '♯')
    .replace(/b(?=\d)/g, '♭')
    .replace(/→/g, '-');
}

export function fromHebrewKeys(input: string): string {
  if (!/[\u05D0-\u05EA]/.test(input)) return input;
  return [...input].map((c) => HEBREW_KEYS[c] ?? c).join('');
}

/** Reads a chord as people type it ("bb", "am7b5", "C/E"). Returns null when it is not a chord. */
export function parseChord(input: string): Chord | null {
  const m = SYMBOL.exec(fromHebrewKeys(input).replace(/\s+/g, ''));
  if (!m) return null;
  const [, root, accidental, quality, bass, bassAccidental] = m;
  if (!QUALITY.test(quality)) return null;
  return {
    root: root.toUpperCase() + sign(accidental),
    quality: tidyQuality(quality),
    bass: bass ? bass.toUpperCase() + sign(bassAccidental) : null,
  };
}

export const formatChord = (c: Chord) => c.root + c.quality + (c.bass ? '/' + c.bass : '');

/** Canonical spelling of a typed chord, or the trimmed text itself when it is free text such as "N.C." */
export function normalizeChord(input: string): string {
  const chord = parseChord(input);
  return chord ? formatChord(chord) : input.trim();
}

export function pitchOf(note: string): number {
  const shift = note[1] === '♯' ? 1 : note[1] === '♭' ? -1 : 0;
  return (PITCH[note[0]] + shift + 12) % 12;
}

export const isMinor = (c: Chord) => /^m(?!aj)/.test(c.quality);

export interface Key {
  tonic: number;
  minor: boolean;
}

const MAJOR_STEPS: [number, 'M' | 'm' | 'd'][] = [[0, 'M'], [2, 'm'], [4, 'm'], [5, 'M'], [7, 'M'], [9, 'm'], [11, 'd']];
const MINOR_STEPS: [number, 'M' | 'm' | 'd'][] = [[0, 'm'], [2, 'd'], [3, 'M'], [5, 'm'], [7, 'm'], [7, 'M'], [8, 'M'], [10, 'M']];

/** Best guess of the song's key from its chords. The first and last chords count extra. */
export function guessKey(symbols: string[]): Key | null {
  const chords = symbols.map(parseChord).filter((c): c is Chord => c !== null);
  if (!chords.length) return null;
  const kind = (c: Chord) => (/^dim|^ø|^m7♭5/.test(c.quality) ? 'd' : isMinor(c) ? 'm' : 'M');
  let best: Key | null = null;
  let bestScore = -1;
  for (const minor of [false, true]) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const steps = minor ? MINOR_STEPS : MAJOR_STEPS;
      let score = 0;
      chords.forEach((c, i) => {
        const step = (pitchOf(c.root) - tonic + 12) % 12;
        if (steps.some(([s, k]) => s === step && k === kind(c))) score += 1;
        if (step === 0 && kind(c) === (minor ? 'm' : 'M')) {
          if (i === 0) score += 0.6;
          if (i === chords.length - 1) score += 0.7;
        }
      });
      if (score > bestScore) {
        bestScore = score;
        best = { tonic, minor };
      }
    }
  }
  return best;
}

/** Whether a key is written with flats. Major: D♭ E♭ F A♭ B♭. Minor uses its relative major. */
export function usesFlats(key: Key): boolean {
  return [1, 3, 5, 8, 10].includes(key.minor ? (key.tonic + 3) % 12 : key.tonic);
}

export function transposeChord(symbol: string, semitones: number, flats: boolean): string {
  const chord = parseChord(symbol);
  if (!chord || semitones % 12 === 0) return symbol;
  const names = flats ? FLATS : SHARPS;
  const move = (note: string) => names[(((pitchOf(note) + semitones) % 12) + 12) % 12];
  return formatChord({ ...chord, root: move(chord.root), bass: chord.bass && move(chord.bass) });
}

/** Flats or sharps for a whole song after moving it by the given number of semitones. */
export function songUsesFlats(symbols: string[], semitones: number): boolean {
  const key = guessKey(symbols);
  if (!key) return false;
  return usesFlats({ ...key, tonic: (((key.tonic + semitones) % 12) + 12) % 12 });
}

export function keyName(key: Key): string {
  return (usesFlats(key) ? FLATS : SHARPS)[key.tonic] + (key.minor ? 'm' : '');
}

const QUALITIES = [
  '', 'm', '7', 'm7', 'maj7', 'sus4', 'sus2', 'dim', 'aug', '6', 'm6', '9', 'm9', 'maj9', 'add9', 'madd9', '5', '7sus4',
  'm7♭5', 'dim7', 'm(maj7)', 'add11', '11', 'm11', '13', 'aug7', '7♭9', '7♯9', '7♭5', '7♯5', '4-3',
];
const COMMON = ['C', 'G', 'D', 'A', 'E', 'F', 'Am', 'Em', 'Dm', 'Bm', 'B7', 'E7'];

const plain = (s: string) => s.replace(/♯/g, '#').replace(/♭/g, 'b');

/** Suggestions for a typed query. What was typed always comes first when it is a valid chord. */
export function suggestChords(query: string, used: string[], limit = 12): string[] {
  const text = fromHebrewKeys(query).replace(/\s+/g, '');
  const unique = (list: string[]) => [...new Set(list)].slice(0, limit);
  if (!text) return unique([...used, ...COMMON]);

  if (text.endsWith('/')) {
    const base = parseChord(text.slice(0, -1));
    if (!base) return [];
    const flats = base.root.endsWith('♭') || base.root === 'F';
    return unique([4, 3, 7, 10, 2, 5, 9, 11, 0, 1, 6, 8].map((s) => formatChord({ ...base, bass: (flats ? FLATS : SHARPS)[(pitchOf(base.root) + s) % 12] })));
  }

  const m = /^([A-Ga-g])(#|b|♯|♭)?(.*)$/.exec(text);
  if (!m) return [];
  const root = m[1].toUpperCase() + sign(m[2]);
  const typed = plain(m[3]);
  const exact = parseChord(text);
  const key = plain(normalizeChord(text));
  return unique([
    ...(exact ? [formatChord(exact)] : []),
    ...used.filter((s) => plain(s).startsWith(key)),
    ...QUALITIES.filter((q) => plain(q).startsWith(typed)).map((q) => root + q),
    ...(typed || m[2] ? [] : [root + '♯', root + '♭']),
  ]);
}
