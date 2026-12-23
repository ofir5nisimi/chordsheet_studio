import { useEffect, useRef, useState } from 'react';
import { ArchiveRestore, CircleHelp, ClipboardPaste, Download, FolderOpen, Languages, Plus, Search, Trash2, X } from 'lucide-react';
import type { StoredSong } from '../song/library';
import type { Strings } from './strings';

export interface SongsProps {
  songs: StoredSong[];
  currentId: string;
  oldSongs: number;
  t: Strings;
  onOpen: (id: string) => void;
  onNew: () => void;
  onPaste: () => void;
  onDelete: (song: StoredSong) => void;
  onImport: () => void;
  onBackup: () => void;
  onImportOld: () => void;
  onLanguage: () => void;
  onHelp: () => void;
}

/** The list of songs at the side of a wide window. */
export function SongsPane(props: SongsProps) {
  return <aside className="songs" aria-label={props.t.songs}><SongList {...props} /></aside>;
}

/** The same list over the page, where there is no room beside it. */
export function SongsDrawer({ onClose, children, ...props }: SongsProps & { onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="songs drawer" dir={props.t.dir} aria-label={props.t.songs} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <SongList {...props} onClose={onClose} />
      {/* An open dialog blocks everything outside it, so its messages have to be inside. */}
      {children}
    </dialog>
  );
}

function SongList({ songs, currentId, oldSongs, t, onOpen, onNew, onPaste, onDelete, onImport, onBackup, onImportOld, onLanguage, onHelp, onClose }: SongsProps & { onClose?: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const found = songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q));
  const date = new Intl.DateTimeFormat(t.dir === 'rtl' ? 'he' : 'en', { dateStyle: 'medium' });
  const isNew = !songs.some((s) => s.id === currentId);

  return (
    <>
      <header>
        <h2>{t.songs}</h2>
        <button className="icon primary" title={t.newSong} aria-label={t.newSong} onClick={onNew}><Plus /></button>
        {onClose && <button className="icon quiet" title={t.close} aria-label={t.close} onClick={onClose}><X /></button>}
      </header>
      <label className="search">
        <Search />
        <input type="search" value={query} placeholder={t.search} aria-label={t.search} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <ul>
        {isNew && !q && (
          <li data-current="true"><button className="song" onClick={() => onOpen(currentId)}><strong>{t.untitled}</strong></button></li>
        )}
        {found.map((song) => (
          <li key={song.id} data-current={song.id === currentId}>
            <button className="song" aria-current={song.id === currentId || undefined} onClick={() => onOpen(song.id)}>
              <strong dir="auto">{song.title || t.untitled}</strong>
              <span dir="auto">{song.artist || date.format(song.updatedAt)}</span>
            </button>
            <button className="icon quiet" aria-label={`${t.remove}: ${song.title || t.untitled}`} title={t.remove} onClick={() => onDelete(song)}><Trash2 /></button>
          </li>
        ))}
        {found.length === 0 && (q || !isNew) && <li className="empty">{t.noMatch}</li>}
      </ul>
      <footer>
        <button onClick={onPaste}><ClipboardPaste />{t.pasteSong}</button>
        {oldSongs > 0 && <button onClick={onImportOld}><ArchiveRestore />{t.importOld(oldSongs)}</button>}
        <button disabled={!songs.length} onClick={onBackup}><Download />{t.backupAll}</button>
        <button onClick={onImport}><FolderOpen />{t.importFile}</button>
        <div className="row">
          <button className="quiet" onClick={onHelp}><CircleHelp />{t.help}</button>
          <button className="quiet" onClick={onLanguage}><Languages />{t.otherLanguage}</button>
        </div>
      </footer>
    </>
  );
}
