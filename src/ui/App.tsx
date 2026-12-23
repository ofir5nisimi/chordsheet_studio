import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Node } from 'prosemirror-model';
import {
  ClipboardCopy, ClipboardPaste, CopyPlus, FileText, FoldVertical, Languages, Library as LibraryIcon, Minus, PilcrowLeft, PilcrowRight, Plus, Printer, Redo2, SeparatorVertical, Undo2,
} from 'lucide-react';
import { PAGE_W } from '../editor/flow';
import { sheetHeight, type SheetEditor } from '../editor/SheetEditor';
import { download, safeName } from '../output/download';
import { enablePrinting } from '../output/print';
import { snapshotPages } from '../output/snapshot';
import {
  currentSongId, deleteSong, fromFile, importLegacySongs, legacySongCount, listSongs, loadSong, restoreSong, saveSong, setCurrentSongId, songKey, toFile, type StoredSong,
} from '../song/library';
import { FONT_MAX, FONT_MIN, makeSong, newId, readSong } from '../song/schema';
import { Library } from './Library';
import { Sheet } from './Sheet';
import { STRINGS, type Language } from './strings';

interface Current {
  id: string;
  createdAt: number;
  doc: Node;
}

function firstSong(language: Language): Current {
  const stored = loadSong(currentSongId() ?? '') ?? listSongs()[0];
  if (stored) {
    try {
      return { id: stored.id, createdAt: stored.createdAt, doc: readSong(stored.doc) };
    } catch (error) {
      console.error('Could not open the last song', error);
    }
  }
  return blankSong(language);
}

const blankSong = (language: Language): Current => ({
  id: newId(),
  createdAt: Date.now(),
  doc: makeSong({ settings: { dir: language === 'he' ? 'rtl' : 'ltr' } }),
});

const isBlank = (doc: Node) => doc.textContent.trim() === '';

export function App() {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('chordsheet:language') === 'en' ? 'en' : 'he'));
  const t = STRINGS[language];
  const [initial] = useState(() => firstSong(language));
  const current = useRef(initial);
  const [songId, setSongId] = useState(initial.id);
  const [editor, setEditor] = useState<SheetEditor | null>(null);
  const sheet = useRef<HTMLElement | null>(null);
  const [songs, setSongs] = useState<StoredSong[] | null>(null);
  const [oldSongs, setOldSongs] = useState(0);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fitScale;
  const scaleRef = useRef(scale);
  const fileInput = useRef<HTMLInputElement>(null);

  const showText = useCallback((text: string) => setToast({ text }), []);

  const onReady = useCallback((e: SheetEditor | null, el: HTMLElement | null) => {
    setEditor(e);
    sheet.current = el;
  }, []);

  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);
  useEffect(() => enablePrinting(() => (sheet.current ? { sheet: sheet.current, scale: scaleRef.current } : null)), []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = t.dir;
    localStorage.setItem('chordsheet:language', language);
  }, [language, t]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.action ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const el = stage.current!;
    const observer = new ResizeObserver(() => setFitScale(Math.min(1, Math.max(0.3, (el.clientWidth - (el.clientWidth < 700 ? 16 : 64)) / PAGE_W))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ---- Saving: every change is stored by itself --------------------------------------------

  const flush = useCallback((): boolean => {
    const { id, createdAt, doc } = current.current;
    const now = editor?.doc ?? doc;
    if (now === doc) return true;
    try {
      if (isBlank(now) && !loadSong(id)) return true;
      saveSong(id, now, createdAt);
      setCurrentSongId(id);
      current.current = { id, createdAt, doc: now };
      setSaveState('saved');
      return true;
    } catch (error) {
      console.error('Saving failed', error);
      setSaveState('failed');
      return false;
    }
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let timer = 0;
    const unsubscribe = editor.subscribe(() => {
      document.title = editor.doc.child(0).textContent.trim() || 'ChordSheet Studio';
      if (editor.doc === current.current.doc) return;
      setSaveState((s) => (s === 'failed' ? s : 'saving'));
      clearTimeout(timer);
      timer = window.setTimeout(flush, 400);
    });
    document.title = editor.doc.child(0).textContent.trim() || 'ChordSheet Studio';
    const onHide = () => void flush();
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!flush()) e.preventDefault();
    };
    // The same song open in another tab: follow it, unless this tab has newer changes.
    const onStorage = (e: StorageEvent) => {
      const { id, doc } = current.current;
      if (e.key !== songKey(id) || !e.newValue || editor.doc !== doc) return;
      try {
        const stored = loadSong(id)!;
        const next = readSong(stored.doc);
        current.current = { id, createdAt: stored.createdAt, doc: next };
        editor.load(next);
      } catch (error) {
        console.error('Could not follow the other tab', error);
      }
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onLeave);
    window.addEventListener('storage', onStorage);
    return () => {
      clearTimeout(timer);
      flush();
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onLeave);
      window.removeEventListener('storage', onStorage);
    };
  }, [editor, flush]);

  const switchTo = useCallback(
    (next: Current) => {
      if (!flush()) return setToast({ text: t.saveFailed });
      current.current = next;
      setSongId(next.id);
      setCurrentSongId(next.id);
      editor!.load(next.doc);
      setSaveState('saved');
      setSongs(null);
      stage.current?.scrollTo(0, 0);
    },
    [editor, flush, t],
  );

  const openSong = (id: string) => {
    if (id === songId) return setSongs(null);
    try {
      const stored = loadSong(id)!;
      switchTo({ id, createdAt: stored.createdAt, doc: readSong(stored.doc) });
    } catch (error) {
      console.error(error);
      setToast({ text: t.badFile });
    }
  };

  const importFile = async (file: File) => {
    try {
      const doc = fromFile(await file.text());
      const song = saveSong(newId(), doc);
      switchTo({ id: song.id, createdAt: song.createdAt, doc });
      setToast({ text: t.imported });
    } catch (error) {
      console.error(error);
      setToast({ text: t.badFile });
    }
  };

  const removeSong = (song: StoredSong) => {
    deleteSong(song.id);
    const rest = listSongs();
    if (song.id === songId) {
      const next = blankSong(language);
      current.current = next;
      setSongId(next.id);
      editor!.load(next.doc);
    }
    setSongs(rest);
    setToast({
      text: t.removed,
      action: {
        label: t.undoRemove,
        run: () => {
          restoreSong(song);
          setSongs((list) => list && listSongs());
          setToast(null);
        },
      },
    });
  };

  const songName = () => safeName(editor!.doc.child(0).textContent, t.untitled);

  const savePdf = async () => {
    if (!editor || !sheet.current) return;
    setBusy(true);
    try {
      const pages = snapshotPages(sheet.current, scaleRef.current);
      const { buildPdf } = await import('../output/pdf');
      const bytes = await buildPdf(pages, { title: editor.doc.child(0).textContent, artist: editor.doc.child(1).textContent });
      download(bytes as Uint8Array<ArrayBuffer>, 'application/pdf', songName() + '.pdf');
    } catch (error) {
      console.error(error);
      setToast({ text: t.pdfFailed });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code === 'KeyS') {
        e.preventDefault();
        setToast({ text: flush() ? t.autoSaved : t.saveFailed });
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        flush();
        setOldSongs(legacySongCount());
        setSongs(listSongs());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush, t]);

  const message = toast && (
    <div className="toast" role="status">
      {toast.text}
      {toast.action && <button onClick={toast.action.run}>{toast.action.label}</button>}
    </div>
  );

  return (
    <div className="app" dir={t.dir}>
      <Toolbar
        editor={editor}
        language={language}
        saveState={saveState}
        busy={busy}
        onLibrary={() => {
          flush();
          setOldSongs(legacySongCount());
          setSongs(listSongs());
        }}
        onNew={() => switchTo(blankSong(language))}
        onPdf={savePdf}
        onLanguage={() => setLanguage(language === 'he' ? 'en' : 'he')}
        onToast={showText}
      />
      <main ref={stage} className="stage" dir="ltr">
        <SizedSheet editor={editor} scale={scale}>
          <Sheet initialDoc={initial.doc} scale={scale} t={t} onReady={onReady} onToast={showText} />
        </SizedSheet>
      </main>
      <footer className="zoom" aria-label={t.zoom}>
        <button className="icon" title={t.zoomOut} aria-label={t.zoomOut} onClick={() => setZoom(Math.max(0.3, Math.round((scale - 0.1) * 10) / 10))}><Minus /></button>
        <button title={t.zoomFit} onClick={() => setZoom(null)}>{Math.round(scale * 100)}%</button>
        <button className="icon" title={t.zoomIn} aria-label={t.zoomIn} onClick={() => setZoom(Math.min(3, Math.round((scale + 0.1) * 10) / 10))}><Plus /></button>
      </footer>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void importFile(file);
        }}
      />
      {songs && (
        <Library
          songs={songs}
          currentId={songId}
          oldSongs={oldSongs}
          t={t}
          onOpen={openSong}
          onNew={() => switchTo(blankSong(language))}
          onDelete={removeSong}
          onImport={() => fileInput.current!.click()}
          onExport={() => download(toFile(editor!.doc), 'application/json', songName() + '.json')}
          onImportOld={() => {
            setToast({ text: t.importedOld(importLegacySongs()) });
            setSongs(listSongs());
          }}
          onClose={() => setSongs(null)}
        >
          {/* An open dialog blocks everything outside it, so its messages have to be inside. */}
          {message}
        </Library>
      )}
      {!songs && message}
    </div>
  );
}

const never = () => () => {};
const nothing = () => null;

/** The sheet is scaled with a transform, so its scrolling size has to be given separately. */
function SizedSheet({ editor, scale, children }: { editor: SheetEditor | null; scale: number; children: React.ReactNode }) {
  const state = useSyncExternalStore(editor?.subscribe ?? never, editor?.getSnapshot ?? nothing);
  return <div className="sheet-size" style={{ width: PAGE_W * scale, height: sheetHeight(state?.layout.pages ?? 1) * scale }}>{children}</div>;
}

interface ToolbarProps {
  editor: SheetEditor | null;
  language: Language;
  saveState: 'saved' | 'saving' | 'failed';
  busy: boolean;
  onLibrary: () => void;
  onNew: () => void;
  onPdf: () => void;
  onLanguage: () => void;
  onToast: (text: string) => void;
}

function Toolbar({ editor, language, saveState, busy, onLibrary, onNew, onPdf, onLanguage, onToast }: ToolbarProps) {
  const t = STRINGS[language];
  const state = useSyncExternalStore(editor?.subscribe ?? never, editor?.getSnapshot ?? nothing);
  const sectionNames = useMemo(() => t.sectionNames, [t]);
  if (!editor || !state) return <header className="toolbar" />;
  const { settings, mode } = state;
  // Keep the text cursor where it is when a toolbar button is pressed.
  const keepFocus = (e: React.MouseEvent) => (e.target as Element).closest('button') && e.preventDefault();

  return (
    <header className="toolbar" onMouseDown={keepFocus}>
      <div className="bar">
        <button onClick={onLibrary}><LibraryIcon />{t.songs}</button>
        <button onClick={onNew}><Plus />{t.newSong}</button>
        <span className="save-state" data-state={saveState}>{saveState === 'failed' ? t.saveFailed : saveState === 'saving' ? t.saving : t.saved}</span>
        <span className="space" />
        <span className="page-count">{t.pages(state.layout.pages)}</span>
        <button onClick={() => onToast(editor.fitOnePage() ? t.fits : t.noFit)}><FoldVertical />{t.fit}</button>
        <button onClick={() => window.print()}><Printer />{t.print}</button>
        <button className="primary" disabled={busy} onClick={onPdf}><FileText />{busy ? t.preparing : t.pdf}</button>
        <button onClick={onLanguage}><Languages />{t.otherLanguage}</button>
      </div>
      <div className="bar">
        <div className="group segmented" role="group">
          <button aria-pressed={mode === 'text'} title={t.textHint} onClick={() => editor.setMode('text')}>{t.text}</button>
          <button aria-pressed={mode === 'chords'} title={t.chordsHint} onClick={() => editor.setMode('chords')}>{t.chords}</button>
        </div>
        <div className="group">
          <button className="icon" title={t.undo} aria-label={t.undo} disabled={!state.canUndo} onClick={editor.undo}><Undo2 /></button>
          <button className="icon" title={t.redo} aria-label={t.redo} disabled={!state.canRedo} onClick={editor.redo}><Redo2 /></button>
        </div>
        <select
          value=""
          aria-label={t.section}
          onChange={(e) => {
            if (e.target.value === '*') editor.toggleSection();
            else editor.insertSection(e.target.value);
          }}
        >
          <option value="" disabled>{t.section}</option>
          {sectionNames.map((name) => <option key={name}>{name}</option>)}
          <option value="*">{t.toggleSection}</option>
        </select>
        <button
          title={t.duplicateHint}
          onClick={() => {
            editor.duplicateSection();
            onToast(t.sectionPasted);
          }}
        ><CopyPlus />{t.duplicateSection}</button>
        <div className="group">
          <button
            className="icon"
            title={t.copyChords}
            aria-label={t.copyChords}
            onClick={() => {
              const n = editor.copyChords();
              onToast(n ? t.copied(n) : t.nothingToCopy);
            }}
          ><ClipboardCopy /></button>
          <button className="icon" title={t.pasteChords} aria-label={t.pasteChords} disabled={!state.canPasteChords} onClick={() => {
            editor.pasteChords();
            onToast(t.pasted);
          }}><ClipboardPaste /></button>
        </div>
        <div className="group stepper" role="group" aria-label={t.transpose}>
          <span>{t.key}</span>
          <button className="icon" title={t.down} aria-label={t.down} onClick={() => editor.set({ transpose: (settings.transpose - 1) % 12 })}><Minus /></button>
          <button className="value" dir="ltr" title={t.original} disabled={!settings.transpose} onClick={() => editor.set({ transpose: 0 })}>
            {state.songKey ?? '–'}{settings.transpose ? ` (${settings.transpose > 0 ? '+' : ''}${settings.transpose})` : ''}
          </button>
          <button className="icon" title={t.up} aria-label={t.up} onClick={() => editor.set({ transpose: (settings.transpose + 1) % 12 })}><Plus /></button>
        </div>
        <div className="group stepper" role="group" aria-label={t.fontSize}>
          <span>{t.fontSize}</span>
          <button className="icon" title={t.smaller} aria-label={t.smaller} disabled={settings.fontSize <= FONT_MIN} onClick={() => editor.set({ fontSize: Math.max(FONT_MIN, Math.ceil(settings.fontSize) - 1) })}><Minus /></button>
          <span className="value">{settings.fontSize}</span>
          <button className="icon" title={t.bigger} aria-label={t.bigger} disabled={settings.fontSize >= FONT_MAX} onClick={() => editor.set({ fontSize: Math.min(FONT_MAX, Math.floor(settings.fontSize) + 1) })}><Plus /></button>
        </div>
        <div className="group segmented" role="group" aria-label={t.columns}>
          {[1, 2, 3].map((n) => (
            <button key={n} aria-pressed={settings.columns === n} title={t.column(n)} aria-label={t.column(n)} onClick={() => editor.set({ columns: n })}>{n}</button>
          ))}
        </div>
        <button className="icon" aria-pressed={settings.separators} title={t.separators} aria-label={t.separators} onClick={() => editor.set({ separators: !settings.separators })}><SeparatorVertical /></button>
        <div className="group segmented" role="group" aria-label={t.direction}>
          <button className="icon" aria-pressed={settings.dir === 'rtl'} title={t.rtl} aria-label={t.rtl} onClick={() => editor.set({ dir: 'rtl' })}><PilcrowLeft /></button>
          <button className="icon" aria-pressed={settings.dir === 'ltr'} title={t.ltr} aria-label={t.ltr} onClick={() => editor.set({ dir: 'ltr' })}><PilcrowRight /></button>
        </div>
      </div>
    </header>
  );
}
