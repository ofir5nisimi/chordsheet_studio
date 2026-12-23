import { describe, expect, it } from 'vitest';
import { readSongText, toHeard } from '../../src/song/paste';

const places = (text: string) => readSongText(text)!.lines.map((l) => [l.text.trimEnd(), ...(l.chords ?? []).map((c) => `${c.symbol}@${c.at}`)].join(' '));
const nb = (s: string) => s.replace(/~/g, '\u00a0');

describe('songs copied from a web page', () => {
  it('Hebrew: every chord is above the letter it was above on the page', () => {
    // Laid out like Hebrew chord pages: the chord row goes left to right against the right side, padded on both sides.
    const page = nb(`
D#m~~~~~~~~~~~~~~~
הנהר~שלי~שקט~עכשיו
~~~~~~~~~~~~~~~~D#m
~A#~~~~~~Fm7b5~~
והסירה~מפליגה~אט

מעבר:
|~D#m~|~A#m~|

Bmaj7~~~~~~~~~~~~~~~
אני~שר~לה~שיר~ישנה~~
D#m D#m A#m x2
`);
    const found = places(page);
    expect([found[0], found[2], found[4], found[7]]).toEqual(['הנהר שלי שקט עכשיו D♯m@16', 'והסירה מפליגה אט Fm7♭5@4 A♯@13', 'מעבר', 'אני שר לה שיר ישנה Bmaj7@17']);
    const [, only, , , heading, bars, , , last] = readSongText(page)!.lines;
    expect(only.chords!.map((c) => c.symbol)).toEqual(['D♯m']);
    expect(heading.kind).toBe('section');
    // What was on the left stays on the left.
    expect(bars.chords!.map((c) => c.symbol)).toEqual(['|', 'A♯m', '|', 'D♯m', '|']);
    expect(last.chords!.map((c) => c.symbol)).toEqual(['x2', 'A♯m', 'D♯m', 'D♯m']);
  });

  it('Hebrew typed in a message: spaces before the chords are on the right', () => {
    expect(places('    Am\nהלילה יורד על העיר')).toEqual(['הלילה יורד על העיר Am@4']);
  });

  it('English: chords over words, with section names', () => {
    expect(places('[Verse 1]\nG        D/F#    Em7\nMorning light on the river\n        C\nCarry me home\n\nChorus:\nAm  F\nOh oh')).toEqual([
      'Verse 1', 'Morning light on the river G@0 D/F♯@10 Em7@18', 'Carry me home C@8', '', 'Chorus', 'Oh oh Am@0 F@4',
    ]);
  });

  it('chords written inside the words', () => {
    expect(places('{title: River}\n{artist: Me}\n{c: Chorus}\n[Am]Morning [F#m7]light\n[שלום]\n[C] [G]')).toEqual(['Chorus', 'Morning light Am@0 F♯m7@8', 'שלום', expect.stringMatching(/^ ?C@\d+ G@\d+$/)]);
    expect(readSongText('{title: River}\n{artist: Me}\n[Am]Hi')).toMatchObject({ title: 'River', artist: 'Me', dir: 'ltr' });
  });

  it('takes the name of the song from the page and leaves out its buttons', () => {
    const song = readSongText('דף הבית\nאקורדים לשיר אור בחלון של להקה לדוגמה\nשנה טון\nהדפסה\nקאפו בסריג 3\n\nפתיחה: Am G\nAm     \nהלילה כאן')!;
    expect(song).toMatchObject({ title: 'אור בחלון', artist: 'להקה לדוגמה', capo: 3, dir: 'rtl' });
    expect(song.lines[0]).toMatchObject({ text: 'פתיחה', kind: 'section' });
    expect(song.lines).toHaveLength(3);
    expect(readSongText('Paper Boats Chords by The Samples\nTuning: E A D G B E\nCapo: 2nd fret\n[Intro]\nG D')).toMatchObject({ title: 'Paper Boats', artist: 'The Samples', capo: 2 });
  });

  it('words are not chords', () => {
    for (const text of ['Go Go Go', 'A man and a dog', 'שלום\nעולם', 'Add me', 'Do', 'Be', 'אבא בא', '[Chorus]\nno chords here', '']) expect(readSongText(text), text).toBeNull();
  });

  it('chords next to each other never share a letter', () => {
    const { lines } = readSongText('AmGDmFC\nאבג'.replace('AmGDmFC', 'Am G Dm F C'))!;
    const at = lines[0].chords!.map((c) => c.at);
    expect(new Set(at).size).toBe(5);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('chords that were written for a capo are kept as they sound', () => {
    const lines = readSongText('Am  F\nHello')!.lines;
    expect(toHeard(lines, -3)[0].chords!.map((c) => c.symbol)).toEqual(['Cm', 'A♭']);
    expect(toHeard(toHeard(lines, -3), 3)[0].chords!.map((c) => c.symbol)).toEqual(['Am', 'F']);
  });
});
