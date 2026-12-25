import { useEffect, useSyncExternalStore } from 'react';
import { AlignHorizontalSpaceBetween, ClipboardPaste, Copy, CopyPlus, FileDown, FileText, Minus, Plus, Printer, X } from 'lucide-react';
import type { SheetEditor } from '../editor/SheetEditor';
import { CAPO_MAX, FONT_MAX, FONT_MIN, SPACING_MAX } from '../song/schema';
import { AddSection } from './Bars';
import { keepFocus, SPACING_STEP, useEditor, useSpacing } from './hooks';
import type { Strings } from './strings';

interface Props {
  editor: SheetEditor;
  t: Strings;
  busy: boolean;
  onPdf: () => void;
  onExport: () => void;
  onToast: (text: string) => void;
  /** Only on a phone: how the song is shown on the screen. */
  view?: { paper: boolean; onPaper: (paper: boolean) => void; zoom: React.ReactNode; onClose: () => void };
}

/** Everything about the song, the page and the selected line, always with names. */
export function Panel({ editor, t, busy, onPdf, onExport, onToast, view }: Props) {
  const { settings, songKey, playedKey } = useEditor(editor);
  const pages = useSyncExternalStore(editor.subscribe, editor.countPages);
  const { transpose, capo, fontSize } = settings;

  const lineTools = <SelectedLine editor={editor} t={t} withSections={!!view} onToast={onToast} />;

  return (
    <section className="panel" aria-label={t.settings} onMouseDown={keepFocus}>
      <div className="part output">
        <button className="primary" disabled={busy} onClick={onPdf}><FileText />{busy ? t.preparing : t.pdf}</button>
        <button onClick={() => window.print()}><Printer />{t.print}</button>
        {view && <button className="icon quiet" title={t.close} aria-label={t.close} onClick={view.onClose}><X /></button>}
      </div>
      {view && lineTools}
      <div className="part">
        <h3>{t.song}</h3>
        <div className="field" role="group" aria-label={t.transpose}>
          <span>{t.key}</span>
          <div className="stepper">
            <button className="icon" title={t.down} aria-label={t.down} onClick={() => editor.set({ transpose: (transpose - 1) % 12 })}><Minus /></button>
            <button className="value" title={t.original} disabled={!transpose} onClick={() => editor.set({ transpose: 0 })}>
              {songKey ?? '–'}{transpose ? ` (${transpose > 0 ? '+' : ''}${transpose})` : ''}
            </button>
            <button className="icon" title={t.up} aria-label={t.up} onClick={() => editor.set({ transpose: (transpose + 1) % 12 })}><Plus /></button>
          </div>
        </div>
        <div className="field" role="group" aria-label={t.capo}>
          <span>{t.capo}</span>
          <div className="stepper">
            <button className="icon" title={t.capoDown} aria-label={t.capoDown} disabled={!capo} onClick={() => editor.set({ capo: capo - 1 })}><Minus /></button>
            <span className="value">{capo || t.noCapo}</span>
            <button className="icon" title={t.capoUp} aria-label={t.capoUp} disabled={capo >= CAPO_MAX} onClick={() => editor.set({ capo: capo + 1 })}><Plus /></button>
          </div>
        </div>
        {capo > 0 && playedKey && <p className="note">{t.played(playedKey)}</p>}
        <div className="field" role="group" aria-label={t.direction}>
          <span>{t.direction}</span>
          <div className="segmented">
            <button aria-pressed={settings.dir === 'rtl'} title={t.rtl} aria-label={t.rtl} onClick={() => editor.set({ dir: 'rtl' })}>{t.right}</button>
            <button aria-pressed={settings.dir === 'ltr'} title={t.ltr} aria-label={t.ltr} onClick={() => editor.set({ dir: 'ltr' })}>{t.left}</button>
          </div>
        </div>
      </div>
      <div className="part">
        <h3>{t.paper}<span className="page-count">{t.pages(pages)}</span></h3>
        <div className="field" role="group" aria-label={t.columns}>
          <span>{t.columns}</span>
          <div className="segmented">
            {[1, 2, 3].map((n) => (
              <button key={n} aria-pressed={settings.columns === n} title={t.column(n)} aria-label={t.column(n)} onClick={() => editor.set({ columns: n })}>{n}</button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>{t.separators}</span>
          <input type="checkbox" role="switch" checked={settings.separators} disabled={settings.columns === 1} onChange={(e) => editor.set({ separators: e.target.checked })} />
        </label>
        <div className="field" role="group" aria-label={t.fontSize}>
          <span>{t.fontSize}</span>
          <div className="stepper">
            <button className="icon" title={t.smaller} aria-label={t.smaller} disabled={fontSize <= FONT_MIN} onClick={() => editor.set({ fontSize: Math.max(FONT_MIN, Math.ceil(fontSize) - 1) })}><Minus /></button>
            <span className="value">{fontSize}</span>
            <button className="icon" title={t.bigger} aria-label={t.bigger} disabled={fontSize >= FONT_MAX} onClick={() => editor.set({ fontSize: Math.min(FONT_MAX, Math.floor(fontSize) + 1) })}><Plus /></button>
          </div>
        </div>
        <button className="wide" onClick={() => onToast(editor.fitOnePage() ? t.fits : t.noFit)}>{t.fit}</button>
        {view && (
          <>
            <label className="field">
              <span>{t.showPaper}</span>
              <input type="checkbox" role="switch" checked={view.paper} onChange={(e) => view.onPaper(e.target.checked)} />
            </label>
            <div className="field"><span>{t.zoom}</span>{view.zoom}</div>
          </>
        )}
      </div>
      {!view && lineTools}
      <div className="part">
        <button className="quiet wide" onClick={onExport}><FileDown />{t.exportFile}</button>
      </div>
    </section>
  );
}

function SelectedLine({ editor, t, withSections, onToast }: { editor: SheetEditor; t: Strings; withSections: boolean; onToast: (text: string) => void }) {
  const { doc, selected, canPasteChords } = useEditor(editor);
  const lines = selected.filter((pos) => doc.nodeAt(pos)!.attrs.kind === 'lyric');
  const value = lines.length ? doc.nodeAt(lines[0])!.attrs.spacing : 0;
  const { set, done } = useSpacing(editor, lines, value);
  const chosen = lines.join();
  useEffect(done, [chosen, done]);

  return (
    <div className="part selected-line">
      <h3>{selected.length > 1 ? t.selectedLines(selected.length) : t.selectedLine}</h3>
      {selected.length === 0 ? <p>{t.selectLine}</p> : (
        <>
          <label className="field">
            <span>{t.letterSpacing}</span>
            <input
              type="range"
              min={0}
              max={SPACING_MAX}
              step={SPACING_STEP}
              value={value}
              disabled={!lines.length}
              onChange={(e) => set(Number(e.target.value))}
              onPointerUp={done}
              onBlur={done}
            />
          </label>
          <div className="pair">
            <button
              title={t.copyChords}
              aria-label={t.copyChords}
              onClick={() => {
                const n = editor.copyChords();
                onToast(n ? t.copied(n) : t.nothingToCopy);
              }}
            ><Copy />{t.copy}</button>
            <button
              title={t.pasteChords}
              aria-label={t.pasteChords}
              disabled={!canPasteChords}
              onClick={() => {
                editor.pasteChords();
                onToast(t.pasted);
              }}
            ><ClipboardPaste />{t.paste}</button>
          </div>
          {lines.some((pos) => editor.canSpreadChords(pos)) && (
            <button className="wide" title={t.spreadHint} onClick={() => editor.spreadChords(lines)}><AlignHorizontalSpaceBetween />{t.spreadChords}</button>
          )}
        </>
      )}
      <button
        className="wide"
        title={t.duplicateHint}
        onClick={() => {
          editor.duplicateSection();
          onToast(t.sectionPasted);
        }}
      ><CopyPlus />{t.duplicateSection}</button>
      {withSections && <AddSection editor={editor} t={t} />}
    </div>
  );
}
