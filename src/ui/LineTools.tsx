import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Transaction } from 'prosemirror-state';
import { ClipboardPaste, Copy, Minus, Plus, UnfoldHorizontal } from 'lucide-react';
import type { SheetEditor } from '../editor/SheetEditor';
import { SPACING_MAX } from '../song/schema';
import type { Strings } from './strings';

const STEP = 0.05;

/** Buttons to copy and paste the chords of one line and to space its letters, beside the line under the pointer or the cursor. */
export function LineTools({ editor, scale, t, onToast }: { editor: SheetEditor; scale: number; t: Strings; onToast: (text: string) => void }) {
  const { doc, layout, settings, picker, cursorLine, canPasteChords } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const [pointed, setPointed] = useState<number | null>(null);
  const [spacingLine, setSpacingLine] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paper = root.current!.parentElement!;
    const onMove = (e: PointerEvent) => {
      if (e.buttons || (e.target as Element).closest('.section-tools, .picker')) return;
      const spot = editor.spotAt(e.clientX, e.clientY);
      if (spot) setPointed(spot.line);
    };
    const onLeave = () => setPointed(null);
    paper.addEventListener('pointermove', onMove);
    paper.addEventListener('pointerleave', onLeave);
    return () => {
      paper.removeEventListener('pointermove', onMove);
      paper.removeEventListener('pointerleave', onLeave);
    };
  }, [editor]);

  const box = layout.boxes.find((b) => b.isLine && b.pos === (spacingLine ?? pointed ?? cursorLine));
  const shown = box && !picker && doc.nodeAt(box.pos)?.attrs.kind === 'lyric' && (box.hasChords || box.hasWords || canPasteChords) ? box : null;
  const closeSpacing = useCallback(() => setSpacingLine(null), []);
  return (
    <div ref={root} className="section-tools" data-screen-only>
      {shown && (
        <div
          className="line-tools"
          style={settings.dir === 'rtl' ? { right: `calc(100% - ${shown.x - 1}px)`, top: shown.y } : { left: shown.x + shown.width + 1, top: shown.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {shown.hasChords && (
            <button title={t.copyLine} aria-label={t.copyLine} onClick={() => onToast(t.copied(editor.copyChords(shown.pos)))}><Copy /></button>
          )}
          {canPasteChords && (
            <button
              title={t.pasteLine}
              aria-label={t.pasteLine}
              onClick={() => {
                editor.pasteChords(shown.pos);
                onToast(t.pasted);
              }}
            ><ClipboardPaste /></button>
          )}
          {shown.hasWords && (
            <button title={t.spacing} aria-label={t.spacing} aria-expanded={spacingLine !== null} onClick={() => setSpacingLine(spacingLine === null ? shown.pos : null)}><UnfoldHorizontal /></button>
          )}
        </div>
      )}
      {shown && spacingLine !== null && (
        <div className="unscaled" style={{ transform: `scale(${1 / scale})` }}>
          <Spacing
            editor={editor}
            line={shown.pos}
            value={doc.nodeAt(shown.pos)!.attrs.spacing}
            t={t}
            style={{ left: (settings.dir === 'rtl' ? shown.x : shown.x + shown.width - 250 / scale) * scale, top: (shown.y + shown.rows * shown.rowHeight) * scale + 8 }}
            onClose={closeSpacing}
          />
        </div>
      )}
    </div>
  );
}

interface SpacingProps {
  editor: SheetEditor;
  line: number;
  value: number;
  t: Strings;
  style: React.CSSProperties;
  onClose: () => void;
}

/** Slider, buttons and mouse wheel for the space between the letters of one line. All changes until it closes are one undo. */
function Spacing({ editor, line, value, t, style, onClose }: SpacingProps) {
  const root = useRef<HTMLDivElement>(null);
  const first = useRef<Transaction | undefined>(undefined);
  const current = useRef(value);
  useEffect(() => {
    current.current = value;
  }, [value]);

  const set = useCallback(
    (next: number) => {
      const spacing = Math.min(SPACING_MAX, Math.max(0, Math.round(next / STEP) * STEP));
      if (Math.abs(spacing - current.current) < STEP / 2) return;
      current.current = spacing;
      const tr = editor.setSpacing(line, spacing, first.current);
      first.current ??= tr;
    },
    [editor, line],
  );

  useEffect(() => {
    const el = root.current!;
    el.querySelector('input')!.focus({ preventScroll: true });
    const area = el.closest('.stage')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const dx = Math.max(0, area.left + 8 - r.left) - Math.max(0, r.right - area.right + 8);
    el.style.transform = `translate(${dx}px, ${Math.min(0, area.bottom - 8 - r.bottom)}px)`;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      set(current.current - Math.sign(e.deltaY) * STEP);
    };
    const onDown = (e: Event) => {
      if (!(e.target as Element).closest('.spacing, .line-tools')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      onClose();
      editor.view.focus();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [editor, onClose, set]);

  return (
    <div ref={root} className="spacing" role="dialog" aria-label={t.spacing} dir={t.dir} style={style}>
      <div className="spacing-row">
        <button className="icon" title={t.lessSpace} aria-label={t.lessSpace} disabled={value <= 0} onClick={() => set(value - STEP)}><Minus /></button>
        <input type="range" min={0} max={SPACING_MAX} step={STEP} value={value} aria-label={t.spacing} onChange={(e) => set(Number(e.target.value))} />
        <button className="icon" title={t.moreSpace} aria-label={t.moreSpace} disabled={value >= SPACING_MAX} onClick={() => set(value + STEP)}><Plus /></button>
      </div>
      <button disabled={value === 0} onClick={() => set(0)}>{t.noSpace}</button>
    </div>
  );
}
