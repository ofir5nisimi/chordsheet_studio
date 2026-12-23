import { describe, expect, it } from 'vitest';
import { fromHebrewKeys, guessKey, keyName, normalizeChord, parseChord, songUsesFlats, suggestChords, transposeChord } from '../../src/music/chord';

describe('chord names', () => {
  it.each([
    ['am', 'Am'], ['f#m7', 'F♯m7'], ['bb/d', 'B♭/D'], ['Dm7b5', 'Dm7♭5'], ['C', 'C'], ['gsus4', 'Gsus4'], ['Cmaj7', 'Cmaj7'], ['e7', 'E7'], ['Db', 'D♭'],
  ])('reads %s as %s', (typed, shown) => expect(normalizeChord(typed)).toBe(shown));

  it.each(['hello', 'H', '', 'של', 'Cat', 'Add'])('does not take "%s" for a chord', (text) => expect(parseChord(text)).toBeNull());

  it('understands typing with the Hebrew keyboard on', () => expect(normalizeChord(fromHebrewKeys('שצ'))).toBe('Am'));
});

describe('suggestions', () => {
  it.each(['D', 'G', 'A', 'E', 'Am', 'F#', 'Bb', 'C/G', 'Dm7'])('puts what was typed first: %s', (q) => expect(suggestChords(q, ['D7', 'Gm'])[0]).toBe(normalizeChord(q)));
  it('offers the chords of the song first when nothing is typed', () => expect(suggestChords('', ['F♯m', 'Bm7']).slice(0, 2)).toEqual(['F♯m', 'Bm7']));
});

describe('transpose', () => {
  it('moves root and bass', () => {
    expect(transposeChord('C/E', 2, false)).toBe('D/F♯');
    expect(transposeChord('Am7', -2, false)).toBe('Gm7');
    expect(transposeChord('A', 1, true)).toBe('B♭');
  });
  it('returns to the same chords after a round trip', () => {
    for (const song of [['C', 'Am', 'F', 'G7'], ['E♭', 'Cm', 'A♭', 'B♭7'], ['E', 'C♯m', 'A', 'B7']]) {
      for (let n = -11; n <= 11; n++) {
        const there = song.map((s) => transposeChord(s, n, songUsesFlats(song, n)));
        expect(there.map((s) => transposeChord(s, -n, songUsesFlats(song, 0)))).toEqual(song);
      }
    }
  });
  it('leaves free text alone', () => expect(transposeChord('N.C.', 3, false)).toBe('N.C.'));
});

it('guesses the key', () => {
  const key = (s: string[]) => { const k = guessKey(s); return k && keyName(k); };
  expect(key(['G', 'C', 'D7', 'G'])).toBe('G');
  expect(key(['Am', 'Dm', 'E7', 'Am'])).toBe('Am');
  expect(key([])).toBeNull();
});
