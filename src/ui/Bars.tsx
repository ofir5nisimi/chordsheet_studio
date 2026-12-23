import { ChevronDown, ListMusic, Minus, Music, PanelRight, Plus, Redo2, SlidersHorizontal, Type, Undo2 } from 'lucide-react';
import type { Mode, SheetEditor } from '../editor/SheetEditor';
import { keepFocus, useEditor } from './hooks';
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
}

export function TopBar({ editor, t, saveState, songsOpen, onSongs }: TopBarProps) {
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
    </header>
  );
}

function SaveNote({ state, t }: { state: SaveState; t: Strings }) {
  return <span className="save-state" data-state={state}>{state === 'failed' ? t.saveFailed : state === 'saving' ? t.saving : t.saved}</span>;
}

export function PhoneHeader({ editor, t, saveState, busy, onSongs, onPdf }: { editor: SheetEditor; t: Strings; saveState: SaveState; busy: boolean; onSongs: () => void; onPdf: () => void }) {
  const { doc } = useEditor(editor);
  return (
    <header className="phone-header" onMouseDown={keepFocus}>
      <button className="icon quiet" title={t.songs} aria-label={t.songs} onClick={onSongs}><ListMusic /></button>
      <div className="names">
        <strong dir="auto">{doc.child(0).textContent.trim() || t.untitled}</strong>
        {saveState === 'failed' ? <SaveNote state={saveState} t={t} /> : <span dir="auto">{doc.child(1).textContent}</span>}
      </div>
      <History editor={editor} t={t} />
      <button className="primary" aria-label={t.pdf} disabled={busy} onClick={onPdf}>PDF</button>
    </header>
  );
}

export function PhoneTabs({ editor, t, panelOpen, onMode, onPanel }: { editor: SheetEditor; t: Strings; panelOpen: boolean; onMode: (mode: Mode) => void; onPanel: () => void }) {
  const { mode } = useEditor(editor);
  return (
    <nav className="tabs" onMouseDown={keepFocus}>
      <button aria-pressed={!panelOpen && mode === 'text'} onClick={() => onMode('text')}><Type />{t.text}</button>
      <button aria-pressed={!panelOpen && mode === 'chords'} onClick={() => onMode('chords')}><Music />{t.chords}</button>
      <button aria-pressed={panelOpen} aria-expanded={panelOpen} onClick={onPanel}><SlidersHorizontal />{t.settings}</button>
    </nav>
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
