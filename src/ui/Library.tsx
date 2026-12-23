import { useEffect, useRef, useState } from 'react';
import { FileDown, FileUp, Plus, Trash2, X } from 'lucide-react';
import type { StoredSong } from '../song/library';
import type { Strings } from './strings';

interface Props {
  songs: StoredSong[];
  currentId: string;
  oldSongs: number;
  t: Strings;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (song: StoredSong) => void;
  onImport: () => void;
  onExport: () => void;
  onImportOld: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

export function Library({ songs, currentId, oldSongs, t, onOpen, onNew, onDelete, onImport, onExport, onImportOld, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => dialog.current?.showModal(), []);

  const q = query.trim().toLowerCase();
  const found = songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q));
  const date = new Intl.DateTimeFormat(t.dir === 'rtl' ? 'he' : 'en', { dateStyle: 'medium' });

  return (
    <dialog ref={dialog} className="library" dir={t.dir} aria-label={t.songs} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <header>
        <h2>{t.songs}</h2>
        <button className="icon" aria-label={t.close} title={t.close} onClick={onClose}><X /></button>
      </header>
      <div className="library-actions">
        <button className="primary" onClick={onNew}><Plus />{t.newSong}</button>
        <button onClick={onImport}><FileUp />{t.importFile}</button>
        <button onClick={onExport}><FileDown />{t.exportFile}</button>
      </div>
      {oldSongs > 0 && <button className="old-songs" onClick={onImportOld}>{t.importOld(oldSongs)}</button>}
      {songs.length > 0 && <input type="search" value={query} placeholder={t.search} aria-label={t.search} onChange={(e) => setQuery(e.target.value)} />}
      {found.length === 0 && <p className="empty">{songs.length ? t.noMatch : t.noSongs}</p>}
      <ul>
        {found.map((song) => (
          <li key={song.id} data-current={song.id === currentId}>
            <button className="song" onClick={() => onOpen(song.id)}>
              <strong dir="auto">{song.title || t.untitled}</strong>
              <span dir="auto">{song.artist}</span>
              <time>{date.format(song.updatedAt)}</time>
            </button>
            <button className="icon" aria-label={`${t.remove}: ${song.title || t.untitled}`} title={t.remove} onClick={() => onDelete(song)}><Trash2 /></button>
          </li>
        ))}
      </ul>
      {children}
    </dialog>
  );
}
