import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Node } from 'prosemirror-model';
import { COLUMN_GAP, columnLeft, MARGIN, PAGE_H, PAGE_W } from '../editor/flow';
import { CHORD_SIZE, pageTop, SheetEditor, type Reading, type Spot } from '../editor/SheetEditor';
import { ChordPicker } from './ChordPicker';
import { isTouch, useEditor } from './hooks';
import { LineTools } from './LineTools';
import { Sections } from './Sections';
import type { Strings } from './strings';

interface Props {
  initialDoc: Node;
  scale: number;
  reading: Reading | null;
  /** Settings of the selected line cover part of a phone: a tap then only selects. */
  selectOnly: boolean;
  t: Strings;
  onReady: (editor: SheetEditor | null, sheet: HTMLElement | null) => void;
  onToast: (text: string) => void;
}

/** The paper: pages, the editable text and the chords above it. */
export function Sheet({ initialDoc, scale, reading, selectOnly, t, onReady, onToast }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<SheetEditor | null>(null);
  const first = useRef(initialDoc);

  useLayoutEffect(() => {
    const e = new SheetEditor(sheet.current!, host.current!, first.current);
    setEditor(e);
    onReady(e, sheet.current);
    return () => {
      onReady(null, null);
      e.destroy();
    };
  }, [onReady]);

  useLayoutEffect(() => editor?.setView(scale, reading), [editor, scale, reading]);
  useEffect(() => editor?.setPlaceholders({ title: t.title, artist: t.artist, line: t.line }), [editor, t]);

  return (
    <div ref={sheet} className="sheet" style={{ width: reading?.width ?? PAGE_W, transform: `scale(${scale})` }}>
      {editor && <Pages editor={editor} t={t} />}
      {editor && <Capo editor={editor} />}
      {editor && <SelectedLine editor={editor} />}
      <div ref={host} className="text" />
      {editor && <Chords editor={editor} scale={scale} selectOnly={selectOnly} t={t} />}
      {editor && <LineTools editor={editor} scale={scale} t={t} onToast={onToast} />}
      {editor && <Sections editor={editor} scale={scale} t={t} onToast={onToast} />}
    </div>
  );
}

/** The capo is part of the printed page, in the language of the song. */
function Capo({ editor }: { editor: SheetEditor }) {
  const { layout, settings } = useEditor(editor);
  const { capo, dir } = settings;
  if (!capo) return null;
  const { x, y, width, rowHeight } = layout.boxes[1];
  return <span className="capo" dir={dir} style={{ top: y, lineHeight: `${rowHeight}px`, [dir === 'rtl' ? 'right' : 'left']: dir === 'rtl' ? layout.width - x - width : x }}>{dir === 'rtl' ? `קאפו ${capo}` : `Capo ${capo}`}</span>;
}

/** Marks the line that the tools at the side act on. */
function SelectedLine({ editor }: { editor: SheetEditor }) {
  const { layout, selected } = useEditor(editor);
  const box = selected.length === 1 && layout.boxes.length > 3 && layout.boxes.find((b) => b.pos === selected[0]);
  return box && <i className="selected-row" data-screen-only style={{ left: box.x - 7, top: box.y, width: box.width + 14, height: box.rows * box.rowHeight + 2 }} />;
}

function Pages({ editor, t }: { editor: SheetEditor; t: Strings }) {
  const { layout, settings } = useEditor(editor);
  const { columns, dir } = settings;
  if (!layout.paper) {
    const { x, width } = layout.boxes[0];
    return (
      <div className="page plain" style={{ top: 0, width: layout.width, height: layout.height }}>
        <i className="rule" style={{ left: x, top: layout.boxes[0].y + layout.headerHeight - 9, width, height: 1 }} />
      </div>
    );
  }
  return Array.from({ length: layout.pages }, (_, page) => {
    const boxes = layout.boxes.filter((b) => b.isLine && b.page === page);
    const top = MARGIN + (page ? 0 : layout.headerHeight);
    const bottom = Math.max(0, ...boxes.map((b) => b.y + b.rows * b.rowHeight)) - pageTop(page);
    return (
      <div key={page} className="page" style={{ top: pageTop(page), width: PAGE_W, height: PAGE_H }}>
        {page === 0 && <i className="rule" style={{ left: MARGIN, top: top - 9, width: PAGE_W - 2 * MARGIN, height: 1 }} />}
        {settings.separators &&
          Array.from({ length: columns - 1 }, (_, i) => (
            <i
              key={i}
              className="rule"
              style={{ left: Math.max(columnLeft(i, columns, dir), columnLeft(i + 1, columns, dir)) - COLUMN_GAP / 2, top, width: 1, height: Math.max(0, bottom - top) }}
            />
          ))}
        {/* Where the page really ends: no line can go past this. */}
        <i className="page-end" data-screen-only style={{ left: MARGIN, width: PAGE_W - 2 * MARGIN, top: PAGE_H - MARGIN }} />
        {layout.pages > 1 && <span className="page-number" dir={t.dir} data-screen-only>{t.page(page + 1, layout.pages)}</span>}
      </div>
    );
  });
}

interface Drag {
  id: string;
  startX: number;
  startY: number;
  grabX: number;
  spot: Spot | null;
  moved: boolean;
}

function Chords({ editor, scale, selectOnly, t }: { editor: SheetEditor; scale: number; selectOnly: boolean; t: Strings }) {
  const { layout, settings, mode, selectedChord, picker, usedChords } = useEditor(editor);
  const [ghost, setGhost] = useState<Spot | null>(null);
  const [preview, setPreview] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // Pointing and clicking on the paper. Runs before the text editor sees the event.
  useEffect(() => {
    const paper = root.current!.parentElement!;
    const onMove = (e: PointerEvent) => {
      const target = e.target as Element;
      if (e.pointerType === 'touch' || e.buttons || target.closest('.chord-label, .picker, .section-tools')) return setGhost(null);
      const spot = editor.spotAt(e.clientX, e.clientY);
      setGhost(spot && (mode === 'chords' || spot.inBand) ? spot : null);
    };
    const onLeave = () => setGhost(null);
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest('.chord-label, .picker, .section-tools') || e.button !== 0) return;
      setGhost(null);
      const spot = editor.spotAt(e.clientX, e.clientY);
      const wasOpen = editor.getSnapshot().picker !== null;
      if (spot && !selectOnly && !e.shiftKey && (mode === 'chords' || (spot.inBand && !wasOpen))) {
        e.preventDefault();
        e.stopPropagation();
        setPreview('');
        editor.openPickerAt(e.clientX, e.clientY);
        return;
      }
      editor.closePicker();
      if (!target.closest('.block')) {
        e.preventDefault();
        e.stopPropagation();
        if (wasOpen || !editor.startColumn(e.clientX, e.clientY)) editor.focusNearest(e.clientX, e.clientY);
      }
    };
    paper.addEventListener('pointermove', onMove);
    paper.addEventListener('pointerleave', onLeave);
    paper.addEventListener('mousedown', onDown, true);
    return () => {
      paper.removeEventListener('pointermove', onMove);
      paper.removeEventListener('pointerleave', onLeave);
      paper.removeEventListener('mousedown', onDown, true);
    };
  }, [editor, mode, selectOnly]);

  const finish = useCallback(() => {
    // On a touch screen this would open the keyboard.
    if (mode === 'text' && !isTouch()) editor.view.focus();
  }, [editor, mode]);

  const { fontSize } = settings;
  const chordSize = fontSize * CHORD_SIZE;
  const chordHeight = fontSize * 1.3;
  const shown = layout.chords.map((c) => {
    if (drag?.id === c.id && drag.spot) return { ...c, x: drag.spot.x, y: drag.spot.y };
    if (picker?.editing === c.id && preview) return { ...c, symbol: preview };
    return c;
  });

  return (
    <div ref={root} className="chord-layer" data-mode={mode} style={{ fontSize: chordSize }}>
      {shown.map((c) => (
        <button
          key={c.id}
          type="button"
          tabIndex={-1}
          className="chord-label"
          data-selected={selectedChord === c.id}
          data-dragging={drag?.id === c.id && drag.moved}
          style={{ left: c.x, top: c.y, lineHeight: `${chordHeight}px` }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            editor.closePicker();
            setDrag({ id: c.id, startX: e.clientX, startY: e.clientY, grabX: editor.toSheet(e.clientX, 0).x - c.x, spot: null, moved: false });
          }}
          onPointerMove={(e) => {
            if (!drag || drag.id !== c.id) return;
            if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 3) return;
            const spot = editor.spotAt(e.clientX - drag.grabX * scale, e.clientY);
            setDrag({ ...drag, moved: true, spot: spot ?? drag.spot });
          }}
          onPointerUp={() => {
            if (!drag || drag.id !== c.id) return;
            setDrag(null);
            if (drag.moved) {
              if (drag.spot) editor.moveChord(c.id, drag.spot);
              editor.selectChord(c.id);
            } else if (selectOnly) editor.selectChord(c.id);
            else {
              setPreview('');
              editor.editChord(c.id);
            }
          }}
          onPointerCancel={() => setDrag(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            editor.editChord(c.id);
          }}
          onFocus={() => editor.selectChord(c.id)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 5 : 1;
            if (e.key === 'Delete' || e.key === 'Backspace') {
              editor.deleteChord(c.id);
              editor.view.focus();
            } else if (e.key === 'ArrowLeft') editor.nudgeChord(c.id, -step);
            else if (e.key === 'ArrowRight') editor.nudgeChord(c.id, step);
            else if (e.key === 'Enter') editor.editChord(c.id);
            else if (e.key === 'Escape') setDrag(null);
            else return;
            e.preventDefault();
          }}
        >
          {c.symbol}
        </button>
      ))}
      {picker && !picker.editing ? (
        <span className="ghost" data-screen-only data-open style={{ left: picker.spot.x, top: picker.spot.y, lineHeight: `${chordHeight}px` }}>{preview || '\u00a0'}</span>
      ) : (
        ghost && !drag && !picker && <span className="ghost" data-screen-only style={{ left: ghost.x, top: ghost.y, lineHeight: `${chordHeight}px` }}>+</span>
      )}
      {picker && (
        <div className="unscaled" style={{ transform: `scale(${1 / scale})` }}>
          <ChordPicker
            key={`${picker.spot.pos}/${picker.spot.x}/${picker.editing}`}
            picker={picker}
            used={usedChords}
            scale={scale}
            offset={fontSize * 2.6 * scale}
            t={t}
            onPreview={setPreview}
            onCommit={(s) => {
              editor.commitPicker(s);
              finish();
            }}
            onDelete={() => {
              editor.closePicker();
              editor.deleteChord(picker.editing!);
              finish();
            }}
            onClose={() => {
              editor.closePicker();
              finish();
            }}
          />
        </div>
      )}
    </div>
  );
}

