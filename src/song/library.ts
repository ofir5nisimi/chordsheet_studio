import type { Node } from 'prosemirror-model';
import { convertLegacy, isLegacy } from './legacy';
import { newId, readSong } from './schema';

/** Every song has its own storage entry and is saved while you type. */
export interface StoredSong {
  id: string;
  title: string;
  artist: string;
  createdAt: number;
  updatedAt: number;
  doc: unknown;
}

export const PREFIX = 'chordsheet:song:';
const CURRENT = 'chordsheet:current';
const LEGACY = 'guitar-chords-documents';

export const songKey = (id: string) => PREFIX + id;

export function listSongs(): StoredSong[] {
  const songs: StoredSong[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (!key.startsWith(PREFIX)) continue;
    const song = loadSong(key.slice(PREFIX.length));
    if (song) songs.push(song);
  }
  return songs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadSong(id: string): StoredSong | null {
  try {
    const song = JSON.parse(localStorage.getItem(songKey(id)) ?? 'null');
    return song && song.id === id && song.doc ? song : null;
  } catch {
    return null;
  }
}

/** Throws when the browser refuses to store it, so the caller can tell the user. */
export function saveSong(id: string, doc: Node, createdAt = Date.now()): StoredSong {
  const song: StoredSong = {
    id,
    title: doc.child(0).textContent.trim(),
    artist: doc.child(1).textContent.trim(),
    createdAt,
    updatedAt: Date.now(),
    doc: doc.toJSON(),
  };
  localStorage.setItem(songKey(id), JSON.stringify(song));
  return song;
}

export const deleteSong = (id: string) => localStorage.removeItem(songKey(id));
export const restoreSong = (song: StoredSong) => localStorage.setItem(songKey(song.id), JSON.stringify(song));
export const currentSongId = () => localStorage.getItem(CURRENT);
export const setCurrentSongId = (id: string) => localStorage.setItem(CURRENT, id);

const FORMAT = 'chordsheet-studio';

export const toFile = (doc: Node) => JSON.stringify({ format: FORMAT, version: 2, song: doc.toJSON() }, null, 1);

/** All songs in one file. */
export const toBackup = (songs: StoredSong[]) => JSON.stringify({ format: FORMAT, version: 2, songs });

/** The songs of a backup file, or null when the file is something else. Damaged songs are left out. */
export function readBackup(text: string): StoredSong[] | null {
  const json = JSON.parse(text);
  if (json?.format !== FORMAT || !Array.isArray(json.songs)) return null;
  return (json.songs as StoredSong[]).filter((song) => {
    try {
      return typeof song.id === 'string' && !!readSong(song.doc);
    } catch (error) {
      console.error('Skipped a damaged song', error);
      return false;
    }
  });
}

function isSame(song: StoredSong, doc: Node): boolean {
  try {
    return readSong(song.doc).eq(doc);
  } catch {
    return false;
  }
}

/** Adds the songs of a backup. Nothing is overwritten: a song that is different here is added as another one. */
export function restoreBackup(songs: StoredSong[]): number {
  let count = 0;
  for (const song of songs) {
    const doc = readSong(song.doc);
    const mine = loadSong(song.id);
    if (mine && isSame(mine, doc)) continue;
    const id = mine ? newId() : song.id;
    const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : Date.now());
    restoreSong({ id, title: doc.child(0).textContent.trim(), artist: doc.child(1).textContent.trim(), createdAt: number(song.createdAt), updatedAt: number(song.updatedAt), doc: doc.toJSON() });
    count++;
  }
  return count;
}

/** Reads a song file, new or old. Throws when it is neither. */
export function fromFile(text: string): Node {
  const json = JSON.parse(text);
  if (isLegacy(json)) return convertLegacy(json);
  if (json?.format !== FORMAT) throw new RangeError('Unknown file');
  return readSong(json.song);
}

function legacySongCount(): number {
  try {
    const list = JSON.parse(localStorage.getItem(LEGACY) ?? '[]');
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

const COPIED = 'chordsheet:old-songs-copied';

/** Old songs that were not copied yet. */
export const oldSongsLeft = () => (localStorage.getItem(COPIED) === String(legacySongCount()) ? 0 : legacySongCount());

/** Copies songs saved by the old version into the new library. The old entry is left untouched. */
export function importLegacySongs(): number {
  let count = 0;
  for (const old of JSON.parse(localStorage.getItem(LEGACY) ?? '[]')) {
    try {
      saveSong(newId(), convertLegacy(old));
      count++;
    } catch (error) {
      console.error('Could not convert an old song', error);
    }
  }
  localStorage.setItem(COPIED, String(legacySongCount()));
  return count;
}
