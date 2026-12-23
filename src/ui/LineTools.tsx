import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ClipboardPaste, Copy } from 'lucide-react';
import type { SheetEditor } from '../editor/SheetEditor';
import type { Strings } from './strings';

/** Copy and paste buttons for the chords of one line, beside the line under the pointer or the cursor. */
export function LineTools({ editor, t, onToast }: { editor: SheetEditor; t: Strings; onToast: (text: string) => void }) {
  const { doc, layout, settings, picker, cursorLine, canPasteChords } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const [pointed, setPointed] = useState<number | null>(null);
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

  const box = layout.boxes.find((b) => b.isLine && b.pos === (pointed ?? cursorLine));
  const shown = box && !picker && doc.nodeAt(box.pos)?.attrs.kind === 'lyric' && (box.hasChords || canPasteChords) ? box : null;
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
        </div>
      )}
    </div>
  );
}
