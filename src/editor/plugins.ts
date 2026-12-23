import { chainCommands, baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type Node } from 'prosemirror-model';
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { artistType, chordType, lineType, makeLine, newId, schema, sectionName, titleType } from '../song/schema';

/** Set on transactions that place or remove chords on purpose. */
export const CHORD_EDIT = 'chordEdit';

export interface ChordAt {
  id: string;
  symbol: string;
  dx: number;
  from: number;
  to: number;
}

export function chordsIn(doc: Node, from = 0, to = doc.content.size): ChordAt[] {
  const found: ChordAt[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const mark = chordType.isInSet(node.marks);
    if (mark) found.push({ ...(mark.attrs as { id: string; symbol: string; dx: number }), from: pos, to: pos + node.nodeSize });
  });
  return found;
}

const enter: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const parent = $from.parent;
  if (!dispatch) return true;
  const tr = state.tr;
  if (parent.type === titleType || parent.type === artistType) {
    tr.setSelection(TextSelection.near(tr.doc.resolve($from.after()), 1));
  } else if ($from.pos === $to.pos && $from.parentOffset === 0 && parent.content.size) {
    // At the start of a line: push the line down as it is, with its kind and chords.
    const at = $from.before();
    if (parent.attrs.columnBreak) tr.setNodeAttribute(at, 'columnBreak', false);
    tr.insert(at, lineType.create({ columnBreak: parent.attrs.columnBreak }));
  } else {
    tr.deleteSelection();
    tr.split(tr.mapping.map($from.pos), 1, [{ type: lineType }]);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

const newColumn: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== lineType) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  if ($from.parentOffset > 0) tr.split($from.pos, 1, [{ type: lineType, attrs: { columnBreak: true } }]);
  else tr.setNodeAttribute($from.before(), 'columnBreak', true);
  dispatch(tr.scrollIntoView());
  return true;
};

const backspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0) return false;
  const line = $from.parent;
  if (line.type !== lineType) return true;
  const at = $from.before();
  const tr = state.tr;
  if (line.attrs.columnBreak) tr.setNodeAttribute(at, 'columnBreak', false);
  else if (line.attrs.kind === 'section' && line.content.size) tr.setNodeAttribute(at, 'kind', 'lyric');
  else {
    const before = state.doc.resolve(at).nodeBefore!;
    if (before.type !== lineType) return true;
    if (!before.content.size) tr.delete(at - before.nodeSize, at);
    else tr.join(at);
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};

const forwardDelete: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset < $from.parent.content.size) return false;
  if ($from.parent.type !== lineType) return true;
  const at = $from.after();
  const after = state.doc.resolve(at).nodeAfter;
  if (after) dispatch?.(($from.parent.content.size ? state.tr.join(at) : state.tr.delete($from.before(), at)).scrollIntoView());
  return true;
};

/** Typing over or fixing a word should not lose the chord above it, so move it to the nearest letter. */
function keepChords(trs: readonly Transaction[], before: EditorState, after: EditorState, tr: Transaction) {
  if (trs.some((t) => t.getMeta(CHORD_EDIT) || t.getMeta('uiEvent') === 'cut' || t.getMeta('uiEvent') === 'drop')) return;
  const present = new Set(chordsIn(after.doc).map((c) => c.id));
  for (const chord of chordsIn(before.doc)) {
    if (present.has(chord.id)) continue;
    const $old = before.doc.resolve(chord.from);
    const start = $old.start();
    const deleted = (pos: number) => {
      let p = pos;
      for (const t of trs) {
        const r = t.mapping.mapResult(p, 1);
        if (r.deletedAfter) return true;
        p = r.pos;
      }
      return false;
    };
    const text = $old.parent.textContent;
    const gone = [...text].length ? Array.from(text, (_, i) => i).filter((i) => deleted(start + i)) : [];
    if (gone.length === text.length || /\S\s+\S/.test(gone.map((i) => text[i]).join(''))) continue;
    const mapped = trs.reduce((p, t) => t.mapping.map(p, 1), chord.from);
    const $new = tr.doc.resolve(Math.min(mapped, tr.doc.content.size));
    if ($new.parent.type !== lineType || !$new.parent.content.size) continue;
    const taken = new Set(chordsIn(tr.doc, $new.start(), $new.end()).map((c) => c.from - $new.start()));
    let best = -1;
    for (let i = 0; i < $new.parent.content.size; i++) {
      if (taken.has(i)) continue;
      if (best < 0 || Math.abs(i - $new.parentOffset) < Math.abs(best - $new.parentOffset)) best = i;
    }
    if (best < 0) continue;
    tr.addMark($new.start() + best, $new.start() + best + 1, chordType.create({ id: chord.id, symbol: chord.symbol, dx: chord.dx }));
  }
}

const chordKeeper = new Plugin({
  appendTransaction(trs, before, after) {
    if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('history$'))) return null;
    const tr = after.tr;
    keepChords(trs, before, after, tr);
    const seen = new Set<string>();
    for (const c of chordsIn(tr.doc)) {
      if (seen.has(c.id)) tr.addMark(c.from, c.to, chordType.create({ id: newId(), symbol: c.symbol, dx: c.dx }));
      seen.add(c.id);
    }
    return tr.docChanged ? tr : null;
  },
});

function pasteText(view: EditorView, text: string): boolean {
  const rows = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\n+$/, '').split('\n');
  const { state } = view;
  const { $from } = state.selection;
  if (rows.length === 1) {
    view.dispatch(state.tr.insertText(rows[0]).scrollIntoView().setMeta('paste', true));
    return true;
  }
  const toLine = (row: string) => {
    const name = sectionName(row);
    return name ? makeLine({ text: name, kind: 'section' }) : makeLine({ text: row });
  };
  const tr = state.tr;
  if ($from.parent.type === lineType) {
    const lines = rows.map(toLine);
    const alone = $from.parent.content.size === 0 && state.selection.empty;
    // Into an empty line the pasted lines go in whole, otherwise they join the text around the cursor.
    if (alone) {
      tr.replaceWith($from.before(), $from.after(), lines);
      tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map($from.after()) - 1), -1));
    } else tr.replaceSelection(new Slice(Fragment.from(lines), 1, 1));
  } else {
    tr.insertText(rows[0]);
    const body = tr.doc.child(0).nodeSize + tr.doc.child(1).nodeSize;
    const first = tr.doc.child(2);
    const lines = rows.slice(1).map(toLine);
    if (first.content.size) tr.insert(body, lines);
    else tr.replaceWith(body, body + first.nodeSize, lines);
  }
  view.dispatch(tr.scrollIntoView().setMeta('paste', true));
  return true;
}

/** Plain text for other programs: chords on their own row above the words. */
function sliceToText(slice: Slice): string {
  const rows: string[] = [];
  slice.content.forEach((node) => {
    const body = node.isTextblock ? node : schema.nodes.line.create(null, slice.content);
    if (!node.isTextblock && rows.length) return;
    let chords = '';
    body.forEach((child, offset) => {
      const mark = chordType.isInSet(child.marks);
      if (mark) chords = (chords && chords.length >= offset ? chords + ' ' : chords.padEnd(offset)) + mark.attrs.symbol;
    });
    if (chords) rows.push(chords);
    rows.push(body.attrs.kind === 'section' ? `[${body.textContent}]` : body.textContent);
  });
  return rows.join('\n');
}

const input = new Plugin({
  props: {
    handleTextInput(view, from, to, text) {
      if (text !== ']' || from !== to) return false;
      const $pos = view.state.doc.resolve(from);
      if ($pos.parent.type !== lineType || $pos.parentOffset !== $pos.parent.content.size) return false;
      const name = sectionName($pos.parent.textContent + ']');
      if (!name) return false;
      view.dispatch(view.state.tr.insertText(name, $pos.start(), $pos.end()).setNodeAttribute($pos.before(), 'kind', 'section'));
      return true;
    },
    handlePaste(view, event) {
      const html = event.clipboardData?.getData('text/html') ?? '';
      if (/data-(cs|chord)\b/.test(html)) return false;
      const text = event.clipboardData?.getData('text/plain');
      return text ? pasteText(view, text) : false;
    },
    clipboardTextSerializer: sliceToText,
  },
});

export const songPlugins = (extraKeys: Record<string, Command>) => [
  history(),
  chordKeeper,
  input,
  keymap({
    ...extraKeys,
    'Mod-z': undo,
    'Mod-y': redo,
    'Mod-Shift-z': redo,
    Enter: enter,
    'Shift-Enter': enter,
    'Mod-Enter': newColumn,
    Backspace: chainCommands(backspace, baseKeymap.Backspace),
    'Shift-Backspace': chainCommands(backspace, baseKeymap.Backspace),
    Delete: chainCommands(forwardDelete, baseKeymap.Delete),
  }),
  keymap(baseKeymap),
];
