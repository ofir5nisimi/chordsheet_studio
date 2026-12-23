import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Node } from 'prosemirror-model';
import { flushSync } from 'react-dom';
import { PAGE_W } from '../editor/flow';
import { type Mode, type SheetEditor } from '../editor/SheetEditor';
import { download, safeName } from '../output/download';
import { enablePrinting } from '../output/print';
import { snapshotPages } from '../output/snapshot';
import {
  currentSongId, deleteSong, fromFile, importLegacySongs, listSongs, loadSong, oldSongsLeft, PREFIX, readBackup, restoreBackup, restoreSong, saveSong, setCurrentSongId, songKey, toBackup, toFile, type StoredSong,
} from '../song/library';
import { measureOf, readSongText, textRows, toHeard } from '../song/paste';
import { makeSong, newId, readSong } from '../song/schema';
import { Columns, PhoneBar, TopBar, Zoom, type SaveState } from './Bars';
import { Help } from './Help';
import { isTouch, PHONE, PLAY_SIZES, useMedia } from './hooks';
import { Panel } from './Panel';
import { PasteSong } from './PasteSong';
import { Play } from './Play';
import { Sheet } from './Sheet';
import { SongsDrawer, SongsPane, type SongsProps } from './Songs';
import { STRINGS, type Language } from './strings';

/** Letters of a song on a phone, in screen pixels. */
const READING_SIZE = 16;
/** Widest text on the play screen, in letters' heights, so that the eyes do not have to travel. */
const PLAY_WIDTH = 34;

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

/** A phone scrolls the whole document, so that the browser can hide its address bar. */
const scrollerOf = (stage: HTMLElement): Element => (matchMedia(PHONE).matches ? document.scrollingElement! : stage);

const isBlank = (doc: Node) => doc.textContent.trim() === '';

export function App() {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('chordsheet:language') === 'en' ? 'en' : 'he'));
  const t = STRINGS[language];
  const [initial] = useState(() => firstSong(language));
  const current = useRef(initial);
  const [songId, setSongId] = useState(initial.id);
  const [editor, setEditor] = useState<SheetEditor | null>(null);
  const sheet = useRef<HTMLElement | null>(null);
  const [songs, setSongs] = useState(listSongs);
  const [oldSongs, setOldSongs] = useState(oldSongsLeft);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const phone = useMedia(PHONE);
  const wide = useMedia('(min-width: 1180px)');
  const [songsDocked, setSongsDocked] = useState(() => localStorage.getItem('chordsheet:songs') !== 'hidden');
  const [drawer, setDrawer] = useState(false);
  const [help, setHelp] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showPaper, setShowPaper] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playSize, setPlaySize] = useState(() => {
    const kept = Number(localStorage.getItem('chordsheet:play-size'));
    return kept >= PLAY_SIZES.min && kept <= PLAY_SIZES.max ? kept : matchMedia(PHONE).matches ? 20 : 28;
  });
  const [printing, setPrinting] = useState(false);
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(1000);
  const [zoom, setZoom] = useState<number | null>(null);
  const fontSize = useSyncExternalStore(editor?.subscribe ?? never, () => editor?.getSnapshot().settings.fontSize ?? 14);
  // A phone shows the song as one column of large letters. The pages are still what is printed.
  const reads = playing || (phone && !showPaper);
  const base = playing ? playSize / fontSize : reads ? READING_SIZE / fontSize : Math.min(1, Math.max(0.3, (room - (phone ? 16 : 64)) / PAGE_W));
  const scale = playing ? base : (zoom ?? base);
  const reading = useMemo(
    () => {
      if (!reads || printing) return null;
      const margin = playing ? Math.max(16, (room - PLAY_WIDTH * playSize) / 2) : 16;
      return { width: room / scale, margin: margin / scale, top: (playing ? 24 : margin) / scale, minHeight: (playing ? 0 : window.screen.height) / scale };
    },
    [reads, playing, playSize, printing, room, scale],
  );
  const fileInput = useRef<HTMLInputElement>(null);

  const showText = useCallback((text: string) => setToast({ text }), []);

  const onReady = useCallback((e: SheetEditor | null, el: HTMLElement | null) => {
    setEditor(e);
    sheet.current = el;
  }, []);

  /** Reads the real pages at full size, whatever the zoom is and even while a phone shows the song in one column. */
  const readPages = useCallback(() => {
    if (!sheet.current) return [];
    const scroller = scrollerOf(stage.current!);
    const { scrollTop, scrollLeft } = scroller;
    flushSync(() => setPrinting(true));
    const pages = snapshotPages(sheet.current, 1);
    flushSync(() => setPrinting(false));
    scroller.scrollTo(scrollLeft, scrollTop);
    return pages;
  }, []);
  useEffect(() => {
    // The browser lays the window out as paper while it prints, which loses the scroll position.
    let place = { left: 0, top: 0 };
    return enablePrinting(
      () => {
        const { scrollLeft, scrollTop } = scrollerOf(stage.current!);
        place = { left: scrollLeft, top: scrollTop };
        return readPages();
      },
      () => setTimeout(() => stage.current && scrollerOf(stage.current).scrollTo(place), 50),
    );
  }, [readPages]);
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
    const observer = new ResizeObserver(() => setRoom(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A sheet that is wider than the window starts at the beginning of its lines, and zooming keeps the same part in view.
  const across = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = stage.current!;
    const hidden = el.scrollWidth - el.clientWidth;
    if (hidden > 0) el.scrollLeft = hidden * (across.current ?? (editor?.getSnapshot().settings.dir === 'ltr' ? 0 : 1));
    else across.current = null;
  }, [editor, scale, room, songId]);

  // While the settings are open, or chords are placed, a tap on a line selects it without opening the keyboard.
  const mode = useSyncExternalStore(editor?.subscribe ?? never, () => editor?.getSnapshot().mode ?? 'text');
  useEffect(() => {
    editor?.setCovered(phone);
    editor?.setKeyboard(!(phone && (panelOpen || mode === 'chords')));
  }, [editor, phone, panelOpen, mode]);

  useEffect(() => {
    editor?.onChordsPasted((chords) => setToast({ text: t.chordsFound(chords) }));
  }, [editor, t]);

  // ---- Saving: every change is stored by itself --------------------------------------------

  const flush = useCallback((): boolean => {
    const { id, createdAt, doc } = current.current;
    const now = editor?.doc ?? doc;
    if (now === doc) return true;
    try {
      if (isBlank(now) && !loadSong(id)) return true;
      const saved = saveSong(id, now, createdAt);
      setSongs((list) => [saved, ...list.filter((s) => s.id !== id)]);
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
      if (e.key?.startsWith(PREFIX)) setSongs(listSongs());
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
      setDrawer(false);
      scrollerOf(stage.current!).scrollTo(0, 0);
    },
    [editor, flush, t],
  );

  const openSong = (id: string) => {
    if (id === songId) return setDrawer(false);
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
      const text = await file.text();
      const backup = readBackup(text);
      if (backup) {
        flush();
        setToast({ text: t.restored(restoreBackup(backup)) });
        return setSongs(listSongs());
      }
      const doc = fromFile(text);
      const song = saveSong(newId(), doc);
      setSongs(listSongs());
      switchTo({ id: song.id, createdAt: song.createdAt, doc });
      setToast({ text: t.imported });
    } catch (error) {
      console.error(error);
      setToast({ text: t.badFile });
    }
  };

  /** A new song from text that was copied somewhere else. */
  const pasteSong = (text: string, html: string) => {
    setPasting(false);
    const song = readSongText(text, measureOf(html));
    const plain = () => {
      const dir = /[\u0590-\u05FF]/.test(text) ? ('rtl' as const) : ('ltr' as const);
      return makeSong({ settings: { dir }, lines: textRows(text).map((row) => ({ text: row })) });
    };
    const doc = song ? makeSong({ title: song.title, artist: song.artist, settings: { dir: song.dir, capo: song.capo }, lines: toHeard(song.lines, -song.capo) }) : plain();
    const saved = saveSong(newId(), doc);
    setSongs(listSongs());
    switchTo({ id: saved.id, createdAt: saved.createdAt, doc });
    if (song) editor!.loosen(2, doc.childCount);
    setToast({ text: song ? t.chordsFound(song.chords) : t.noChords });
  };

  // ---- Playing -----------------------------------------------------------------------------

  const placeBefore = useRef(0);
  const play = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    editor!.closePicker();
    editor!.setLocked(true);
    setPanelOpen(false);
    placeBefore.current = scrollerOf(stage.current!).scrollTop;
    setPlaying(true);
    // Not every browser has it, and the song fills the window anyway.
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const stopPlaying = useCallback(() => {
    editor!.setLocked(false);
    setPlaying(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [editor]);
  const wasPlaying = useRef(false);
  useLayoutEffect(() => {
    if (playing === wasPlaying.current) return;
    wasPlaying.current = playing;
    scrollerOf(stage.current!).scrollTop = playing ? 0 : placeBefore.current;
  }, [playing]);
  useEffect(() => {
    if (!playing) return;
    // The back button of a phone and Escape leave the full screen first.
    const onChange = () => document.fullscreenElement || stopPlaying();
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [playing, stopPlaying]);
  const scroller = useCallback(() => scrollerOf(stage.current!), []);
  const chooseSize = (size: number) => {
    localStorage.setItem('chordsheet:play-size', String(size));
    setPlaySize(size);
  };

  const removeSong = (removed: StoredSong) => {
    if (removed.id === songId) flush();
    const song = loadSong(removed.id) ?? removed;
    deleteSong(song.id);
    if (song.id === songId) {
      const next = blankSong(language);
      current.current = next;
      setSongId(next.id);
      editor!.load(next.doc);
    }
    setSongs(listSongs());
    setToast({
      text: t.removed,
      action: {
        label: t.undoRemove,
        run: () => {
          restoreSong(song);
          setSongs(listSongs());
          setToast(null);
        },
      },
    });
  };

  const songName = () => safeName(editor!.doc.child(0).textContent, t.untitled);

  const savePdf = async () => {
    if (!editor) return;
    setBusy(true);
    try {
      const pages = readPages();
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
        if (wide) setSongsDocked(true);
        else setDrawer(true);
        setTimeout(() => document.querySelector<HTMLElement>('.songs input')?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush, t, wide]);

  const toggleSongs = () => {
    if (!wide) return setDrawer(true);
    localStorage.setItem('chordsheet:songs', songsDocked ? 'hidden' : 'shown');
    setSongsDocked(!songsDocked);
  };

  const chooseMode = (mode: Mode) => {
    setPanelOpen(false);
    editor!.setMode(mode);
    // The keyboard only gets in the way of placing chords.
    if (mode === 'chords' && isTouch()) editor!.view.dom.blur();
  };

  const message = toast && (
    <div className="toast" role="status">
      {toast.text}
      {toast.action && <button onClick={toast.action.run}>{toast.action.label}</button>}
    </div>
  );

  const list: SongsProps = {
    songs,
    currentId: songId,
    oldSongs,
    t,
    onOpen: openSong,
    onNew: () => {
      switchTo(blankSong(language));
      editor!.setMode('text');
      setTimeout(() => editor!.view.focus());
    },
    onPaste: () => {
      setDrawer(false);
      setPasting(true);
    },
    onDelete: removeSong,
    onImport: () => fileInput.current!.click(),
    onBackup: () => {
      flush();
      download(toBackup(listSongs()), 'application/json', `${t.backupName} ${new Date().toLocaleDateString('sv')}.json`);
    },
    onImportOld: () => {
      setToast({ text: t.importedOld(importLegacySongs()) });
      setOldSongs(oldSongsLeft());
      setSongs(listSongs());
    },
    onLanguage: () => setLanguage(language === 'he' ? 'en' : 'he'),
    onHelp: () => {
      setDrawer(false);
      setHelp(true);
    },
  };

  const zoomControl = <Zoom scale={scale} base={phone ? base : 1} t={t} onZoom={setZoom} />;
  const panel = editor && (
    <Panel
      editor={editor}
      t={t}
      busy={busy}
      onPdf={savePdf}
      onExport={() => download(toFile(editor.doc), 'application/json', songName() + '.json')}
      onToast={showText}
      view={phone ? { paper: showPaper, onPaper: (paper) => { setShowPaper(paper); setZoom(null); }, zoom: zoomControl, onClose: () => setPanelOpen(false) } : undefined}
    />
  );

  return (
    <div className="app" dir={t.dir} data-size={phone ? 'phone' : wide ? 'wide' : 'medium'} data-playing={playing || undefined}>
      {wide && songsDocked && <SongsPane {...list} />}
      <div className="work">
        {editor && (phone
          ? (
            <PhoneBar
              editor={editor}
              t={t}
              saveState={saveState}
              panelOpen={panelOpen}
              onSongs={toggleSongs}
              onMode={chooseMode}
              onPlay={play}
              onPanel={() => {
                (document.activeElement as HTMLElement | null)?.blur();
                editor.closePicker();
                setPanelOpen(!panelOpen);
              }}
            />
          )
          : <TopBar editor={editor} t={t} saveState={saveState} songsOpen={wide && songsDocked} onSongs={toggleSongs} onPlay={play} />)}
        <main ref={stage} className="stage" dir="ltr" tabIndex={playing ? -1 : undefined} data-reading={reads} onScroll={(e) => {
          const { scrollWidth, clientWidth, scrollLeft } = e.currentTarget;
          across.current = scrollWidth > clientWidth ? scrollLeft / (scrollWidth - clientWidth) : null;
        }}>
          <SizedSheet editor={editor} scale={scale}>
            <Sheet initialDoc={initial.doc} scale={printing ? 1 : scale} reading={reading} selectOnly={phone && panelOpen} t={t} onReady={onReady} onToast={showText} />
          </SizedSheet>
        </main>
        {playing && editor && <Play editor={editor} t={t} size={playSize} scroller={scroller} onSize={chooseSize} onClose={stopPlaying} />}
        {!phone && !playing && zoomControl}
        {phone && !playing && (panelOpen ? panel : editor && <Columns editor={editor} t={t} />)}
      </div>
      {!phone && panel}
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
      {drawer && !(wide && songsDocked) && <SongsDrawer {...list} onClose={() => setDrawer(false)}>{message}</SongsDrawer>}
      {pasting && <PasteSong t={t} onSong={pasteSong} onClose={() => setPasting(false)} />}
      {help && <Help t={t} onClose={() => setHelp(false)} />}
      {!drawer && message}
    </div>
  );
}

const never = () => () => {};
const nothing = () => null;

/** The sheet is scaled with a transform, so its scrolling size has to be given separately. */
function SizedSheet({ editor, scale, children }: { editor: SheetEditor | null; scale: number; children: React.ReactNode }) {
  const layout = useSyncExternalStore(editor?.subscribe ?? never, editor ? () => editor.getSnapshot().layout : nothing);
  return <div className="sheet-size" style={{ width: (layout?.width ?? PAGE_W) * scale, height: (layout?.height ?? 0) * scale }}>{children}</div>;
}
