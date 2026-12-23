import { describe, expect, it } from 'vitest';
import { chordsIn } from '../../src/editor/plugins';
import { fromFile, toFile } from '../../src/song/library';
import { makeSong, readSong, settingsOf } from '../../src/song/schema';

const song = makeSong({
  title: 'שיר', artist: 'אמן', settings: { columns: 3, transpose: 2 },
  lines: [{ text: 'בית', kind: 'section' }, { text: 'שלום עולם', chords: [{ at: 2, symbol: 'Am' }] }],
});

describe('song files', () => {
  it('come back exactly as saved', () => {
    const back = fromFile(toFile(song));
    expect(back.eq(song)).toBe(true);
    expect(settingsOf(back)).toMatchObject({ columns: 3, transpose: 2 });
    expect(chordsIn(back).map((c) => c.symbol)).toEqual(['Am']);
  });
  it.each(['', 'null', '[]', '{}', '"x"', '{"format":"chordsheet-studio"}', '{"format":"chordsheet-studio","song":{"type":"doc"}}'])('refuse %s', (text) => expect(() => fromFile(text)).toThrow());
  it('from before letter spacing existed still open', () => {
    const json = JSON.parse(toFile(song));
    for (const node of json.song.content) delete node.attrs?.spacing;
    expect(JSON.stringify(json)).not.toContain('spacing');
    expect(fromFile(JSON.stringify(json)).eq(song)).toBe(true);
  });
  it('refuse a spacing that is out of range', () => {
    const json = song.toJSON();
    json.content[3].attrs.spacing = 50;
    expect(() => readSong(json)).toThrow();
  });
  it('refuse unsafe or broken settings', () => {
    const json = song.toJSON();
    for (const bad of [{ columns: 50 }, { fontSize: 'x' }, { dir: 'up' }, { transpose: 99 }]) expect(() => readSong({ ...json, attrs: { ...json.attrs, ...bad } })).toThrow();
  });
});
