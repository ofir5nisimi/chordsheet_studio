import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { ChevronDown, ListMusic, Minus, PanelRight, Play, Plus, Redo2, SlidersHorizontal, Undo2 } from 'lucide-react';
import type { Mode, SheetEditor } from '../editor/SheetEditor';
import { aboveKeyboard, keepFocus, useEditor } from './hooks';
import type { Strings } from './strings';

export type SaveState = 'saved' | 'saving' | 'failed';

export function AddSection({ editor, t }: { editor: SheetEditor; t: Strings }) {
  return (
    <label className="add-section">
      <Plus />
      <select
        value=""
        aria-label={t.section}
        onChange={(e) => {
          if (e.target.value === '*') editor.toggleSection();
          else editor.insertSection(e.target.value);
        }}
      >
        <option value="" disabled>{t.section}</option>
        {t.sectionNames.map((name) => <option key={name}>{name}</option>)}
        <option value="*">{t.toggleSection}</option>
      </select>
      <ChevronDown />
    </label>
  );
}

function History({ editor, t }: { editor: SheetEditor; t: Strings }) {
  const { canUndo, canRedo } = useEditor(editor);
  return (
    <>
      <button className="icon quiet" title={t.undo} aria-label={t.undo} disabled={!canUndo} onClick={editor.undo}><Undo2 /></button>
      <button className="icon quiet redo" title={t.redo} aria-label={t.redo} disabled={!canRedo} onClick={editor.redo}><Redo2 /></button>
    </>
  );
}

interface TopBarProps {
  editor: SheetEditor;
  t: Strings;
  saveState: SaveState;
  songsOpen: boolean;
  onSongs: () => void;
  onPlay: () => void;
}

export function TopBar({ editor, t, saveState, songsOpen, onSongs, onPlay }: TopBarProps) {
  const { mode } = useEditor(editor);
  return (
    <header className="topbar" onMouseDown={keepFocus}>
      <button className="icon quiet flip" title={t.songs} aria-label={t.songs} aria-expanded={songsOpen} onClick={onSongs}><PanelRight /></button>
      <div className="segmented" role="group">
        <button aria-pressed={mode === 'text'} title={t.textHint} onClick={() => editor.setMode('text')}>{t.text}</button>
        <button aria-pressed={mode === 'chords'} title={t.chordsHint} onClick={() => editor.setMode('chords')}>{t.chords}</button>
      </div>
      <History editor={editor} t={t} />
      <AddSection editor={editor} t={t} />
      <SaveNote state={saveState} t={t} />
      <button title={t.playHint} onClick={onPlay}><Play />{t.play}</button>
    </header>
  );
}

function SaveNote({ state, t }: { state: SaveState; t: Strings }) {
  return <span className="save-state" data-state={state}>{state === 'failed' ? t.saveFailed : state === 'saving' ? t.saving : t.saved}</span>;
}

/** On a phone everything is in one slim bar, to leave the screen to the song. */
export function PhoneBar({ editor, t, saveState, panelOpen, onSongs, onMode, onPlay, onPanel }: { editor: SheetEditor; t: Strings; saveState: SaveState; panelOpen: boolean; onSongs: () => void; onMode: (mode: Mode) => void; onPlay: () => void; onPanel: () => void }) {
  const { mode } = useEditor(editor);
  return (
    <header className="topbar" onMouseDown={keepFocus}>
      <button className="icon quiet" title={t.songs} aria-label={t.songs} onClick={onSongs}><ListMusic /></button>
      <div className="segmented" role="group">
        <button aria-pressed={mode === 'text'} onClick={() => onMode('text')}>{t.text}</button>
        <button aria-pressed={mode === 'chords'} onClick={() => onMode('chords')}>{t.chords}</button>
      </div>
      <span className="space" />
      <History editor={editor} t={t} />
      <button className="icon quiet" title={t.play} aria-label={t.play} onClick={onPlay}><Play /></button>
      <button className="icon quiet" title={t.settings} aria-label={t.settings} aria-expanded={panelOpen} onClick={onPanel}><SlidersHorizontal /></button>
      {saveState === 'failed' && <SaveNote state={saveState} t={t} />}
    </header>
  );
}

/** On a phone the columns are shown one below the other. This tells which one the cursor is in, and moves to another. */
export function Columns({ editor, t }: { editor: SheetEditor; t: Strings }) {
  const { settings, picker } = useEditor(editor);
  const current = useSyncExternalStore(editor.subscribe, editor.cursorColumn);
  const pages = useSyncExternalStore(editor.subscribe, editor.countPages);
  const box = useRef<HTMLDivElement>(null);
  const hidden = settings.columns === 1 || picker !== null;
  useLayoutEffect(() => {
    if (hidden) return;
    const place = () => aboveKeyboard(box.current!, 12);
    place();
    visualViewport!.addEventListener('resize', place);
    return () => visualViewport!.removeEventListener('resize', place);
  }, [hidden]);
  if (hidden) return null;
  const page = Math.floor(Math.max(0, current) / settings.columns);
  return (
    <div ref={box} className="columns" role="group" aria-label={t.columns} onMouseDown={keepFocus}>
      <span>{pages > 1 ? t.columnOnPage(page + 1) : t.columnWord}</span>
      <div className="segmented">
        {Array.from({ length: settings.columns }, (_, i) => {
          const column = page * settings.columns + i;
          return <button key={i} aria-pressed={column === current} aria-label={t.goToColumn(i + 1)} title={t.goToColumn(i + 1)} onClick={() => editor.goToColumn(column)}>{i + 1}</button>;
        })}
      </div>
    </div>
  );
}

export function Zoom({ scale, base, t, onZoom }: { scale: number; base: number; t: Strings; onZoom: (scale: number | null) => void }) {
  const step = (by: number) => onZoom(Math.min(3, Math.max(0.3, Math.round((scale + by) * 10) / 10)));
  return (
    <div className="zoom" role="group" aria-label={t.zoom} dir="ltr">
      <button className="icon" title={t.zoomOut} aria-label={t.zoomOut} onClick={() => step(-0.1)}><Minus /></button>
      <button className="value" title={t.zoomFit} onClick={() => onZoom(null)}>{Math.round((scale / base) * 100)}%</button>
      <button className="icon" title={t.zoomIn} aria-label={t.zoomIn} onClick={() => step(0.1)}><Plus /></button>
    </div>
  );
}
