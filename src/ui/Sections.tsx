import { useEffect, useRef, useState } from 'react';
import { Ellipsis, X } from 'lucide-react';
import type { SheetEditor } from '../editor/SheetEditor';
import { useEditor, visibleArea } from './hooks';
import type { Strings } from './strings';

interface Props {
  editor: SheetEditor;
  scale: number;
  t: Strings;
  onToast: (text: string) => void;
}

/** A small button beside every section name, and the menu it opens. Also the label where a new column was asked for. A right click on the name opens it too. */
export function Sections({ editor, scale, t, onToast }: Props) {
  const { doc, layout, settings, canPasteSection } = useEditor(editor);
  const [menu, setMenu] = useState<{ pos: number; x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paper = root.current!.parentElement!;
    const onContextMenu = (e: MouseEvent) => {
      const name = (e.target as Element).closest('.block.line[data-kind="section"]');
      if (!name) return;
      e.preventDefault();
      setMenu({ pos: editor.view.posAtDOM(name, 0) - 1, ...editor.toSheet(e.clientX, e.clientY) });
    };
    paper.addEventListener('contextmenu', onContextMenu);
    return () => paper.removeEventListener('contextmenu', onContextMenu);
  }, [editor]);

  useEffect(() => {
    if (!menu) return;
    const el = list.current!;
    const area = visibleArea(el);
    const r = el.getBoundingClientRect();
    const dx = Math.max(0, area.left + 8 - r.left) - Math.max(0, r.right - area.right + 8);
    const dy = Math.min(0, area.bottom - 8 - r.bottom);
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    el.querySelector('button')!.focus({ preventScroll: true });
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as globalThis.Node)) setMenu(null);
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);

  const run = (action: (pos: number) => void, message?: string) => () => {
    action(menu!.pos);
    setMenu(null);
    if (message) onToast(message);
  };

  return (
    <div ref={root} className="section-tools" data-screen-only>
      {layout.boxes.map((box) => {
        const node = box.isLine ? doc.nodeAt(box.pos) : null;
        if (node?.attrs.kind !== 'section') return null;
        const x = settings.dir === 'rtl' ? box.x : box.x + box.width - 30;
        return (
          <button
            key={box.pos}
            className="section-more"
            aria-label={t.sectionMenu(node.textContent)}
            title={t.sectionMenu(node.textContent)}
            style={{ left: x, top: box.y + box.rowHeight / 2 - 11 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMenu({ pos: box.pos, x, y: box.y + box.rowHeight })}
          ><Ellipsis /></button>
        );
      })}
      {layout.boxes.map((box, i) => {
        const node = box.isLine ? doc.nodeAt(box.pos)! : null;
        if (!node?.attrs.columnBreak) return null;
        // Only where a column of the printed page really starts.
        const { boxes } = editor.onPaper();
        if (boxes[i - 1].isLine && boxes[i - 1].page === boxes[i].page && boxes[i - 1].column === boxes[i].column) return null;
        return (
          <button
            key={`break${box.pos}`}
            className="column-label"
            dir={t.dir}
            title={t.removeColumnBreak}
            aria-label={t.removeColumnBreak}
            style={{ [settings.dir === 'rtl' ? 'left' : 'right']: settings.dir === 'rtl' ? box.x : layout.width - box.x - box.width, top: box.y - (node.attrs.kind === 'section' ? 24 : 18) }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.removeColumnBreak(box.pos)}
          >{layout.paper ? t.columnBreak : t.columnNumber(boxes[i].column + 1)}<X /></button>
        );
      })}
      {menu && (
        <div className="unscaled" style={{ transform: `scale(${1 / scale})` }}>
          <div ref={list} className="menu" role="menu" dir={t.dir} style={{ left: menu.x * scale, top: menu.y * scale + 4 }}>
            <button role="menuitem" onClick={run((pos) => editor.duplicateSection(pos), t.sectionPasted)}>{t.duplicateSection}</button>
            <button role="menuitem" onClick={run((pos) => editor.copySection(pos), t.sectionCopied)}>{t.copySection}</button>
            <button role="menuitem" disabled={!canPasteSection} onClick={run((pos) => editor.pasteSection(pos), t.sectionPasted)}>{t.pasteSection}</button>
            <button role="menuitem" className="danger" onClick={run((pos) => editor.deleteSection(pos))}>{t.deleteSection}</button>
          </div>
        </div>
      )}
    </div>
  );
}
