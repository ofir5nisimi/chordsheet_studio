import { chainCommands, baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type Node } from 'prosemirror-model';
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { measureOf, readSongText, toHeard } from '../song/paste';
import { artistType, chordType, lineType, makeLine, newId, schema, sectionName, settingsOf, shiftOf, titleType } from '../song/schema';

/** Set on transactions that place or remove chords on purpose. */
export const CHORD_EDIT = 'chordEdit';
/** Lists the chords whose letters were just replaced. */
export const CHORDS_HELD = 'chordsHeld';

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
  } else if ($from.pos === $to.pos && parent.content.size && !parent.textContent.slice($from.parentOffset).trim()) {
    // After the last word: chords further along the line stay in it.
    tr.insert($from.after(), lineType.create());
    tr.setSelection(TextSelection.create(tr.doc, $from.after() + 1));
  } else if ($from.pos === $to.pos && $from.parentOffset === 0 && parent.content.size) {
    // At the start of a line: push the line down as it is, with its kind and chords.
    const at = $from.before();
    if (parent.attrs.columnBreak) tr.setNodeAttribute(at, 'columnBreak', false);
    tr.insert(at, lineType.create({ columnBreak: parent.attrs.columnBreak, breakColumn: parent.attrs.breakColumn }));
  } else {
    tr.deleteSelection();
    tr.split(tr.mapping.map($from.pos), 1, [{ type: lineType, attrs: { spacing: parent.attrs.spacing } }]);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

/** `columnAfter` tells which column a break at the start of a line, or inside it, leads to. */
const newColumn = (columnAfter: (line: number, inside: boolean) => number): Command => (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== lineType) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  const breakColumn = columnAfter($from.before(), $from.parentOffset > 0);
  if ($from.parentOffset > 0) tr.split($from.pos, 1, [{ type: lineType, attrs: { columnBreak: true, breakColumn, spacing: $from.parent.attrs.spacing } }]);
  else tr.setNodeAttribute($from.before(), 'columnBreak', true).setNodeAttribute($from.before(), 'breakColumn', breakColumn);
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
    const onlyChords = line.content.size > 0 && !line.textContent.trim();
    if (before.type === lineType && !before.content.size) tr.delete(at - before.nodeSize, at);
    // Words already gone: the next press removes the chords, and the one after that the line.
    else if (onlyChords) tr.delete(at + 1, at + 1 + line.content.size).setMeta(CHORD_EDIT, true);
    else if (before.type !== lineType) return true;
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

/** From the title to the end of the last line, as after Ctrl+A. */
const allSelected = ({ doc, selection }: EditorState) => selection.from <= 1 && selection.to >= doc.content.size - 1;

/**
 * New words under old chords: when letters are replaced inside their line, the chords above them stay in the song.
 * Here each one only gets some letter to hold on to. The editor then puts it back at the exact place it had.
 */
function keepChords(trs: readonly Transaction[], before: EditorState, tr: Transaction) {
  if (trs.some((t) => t.getMeta(CHORD_EDIT) || t.getMeta('uiEvent') === 'cut' || t.getMeta('uiEvent') === 'drop')) return;
  // Lines that were removed or joined take their chords with them.
  if (before.doc.childCount !== tr.doc.childCount) return;
  const present = new Set(chordsIn(tr.doc).map((c) => c.id));
  const old = new Set(chordsIn(before.doc).map((c) => c.id));
  const pasted = trs.some((t) => t.getMeta('paste'));
  const held: string[] = [];
  const { anchor, head } = tr.selection;
  for (const chord of chordsIn(before.doc)) {
    if (present.has(chord.id)) continue;
    const $old = before.doc.resolve(chord.from);
    const start = tr.doc.resolve(0).posAtIndex($old.index(0)) + 1;
    const line = tr.doc.child($old.index(0));
    if (line.type !== lineType || line.attrs.kind === 'section') continue;
    // Words that were pasted with their own chords replace the old ones.
    if (pasted && chordsIn(line).some((c) => !old.has(c.id) && !held.includes(c.id))) continue;
    const taken = new Set(chordsIn(line).map((c) => c.from));
    let best = -1;
    for (let i = 0; i < line.content.size; i++) {
      if (!taken.has(i) && (best < 0 || Math.abs(i - $old.parentOffset) < Math.abs(best - $old.parentOffset))) best = i;
    }
    if (best < 0) {
      best = line.content.size;
      tr.insert(start + best, schema.text(' '));
    }
    tr.addMark(start + best, start + best + 1, chordType.create({ id: chord.id, symbol: chord.symbol, dx: chord.dx }));
    held.push(chord.id);
  }
  if (!held.length) return;
  // Padding goes after the cursor, not before it.
  const inLine = (pos: number) => Math.min(pos, tr.doc.content.size);
  tr.setSelection(TextSelection.create(tr.doc, inLine(anchor), inLine(head))).setMeta(CHORDS_HELD, held);
}

const chordKeeper = new Plugin({
  appendTransaction(trs, before, after) {
    if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('history$'))) return null;
    const tr = after.tr;
    if (!allSelected(before)) keepChords(trs, before, tr);
    else if (!tr.doc.textContent.trim() && tr.doc.childCount === 3) {
      // The whole song was erased: what is left is an empty page, not an empty section name or a spaced line.
      const last = tr.doc.lastChild!;
      if (!last.hasMarkup(lineType)) tr.setNodeMarkup(tr.doc.content.size - last.nodeSize, null, {});
    }
    const seen = new Set<string>();
    for (const c of chordsIn(tr.doc)) {
      if (seen.has(c.id)) tr.addMark(c.from, c.to, chordType.create({ id: newId(), symbol: c.symbol, dx: c.dx }));
      seen.add(c.id);
    }
    return tr.docChanged ? tr : null;
  },
});

type OnChords = (chords: number, firstLine: number, lines: number) => void;

/** A copied song goes in as whole lines, with every chord above its letter. False when it has no chords. */
function pasteChords(view: EditorView, text: string, html: string, onChords: OnChords): boolean {
  const song = readSongText(text, measureOf(html));
  if (!song) return false;
  const { state } = view;
  const { $from, empty } = state.selection;
  const tr = state.tr;
  if (!empty) tr.deleteSelection();
  const known = chordsIn(tr.doc).map((c) => c.symbol);
  if (song.capo && !known.length) tr.setDocAttribute('capo', song.capo);
  const lines = toHeard(song.lines, shiftOf(settingsOf(tr.doc)), known).map(makeLine);
  for (const [i, value] of [song.title, song.artist].entries()) {
    const at = i ? tr.doc.child(0).nodeSize : 0;
    if (value && !tr.doc.child(i).content.size) tr.insertText(value, at + 1);
  }
  const $at = tr.doc.resolve(tr.mapping.map($from.pos));
  // From the title the song goes to the first line.
  const index = Math.max(2, $at.index(0));
  const line = tr.doc.child(index);
  const start = tr.doc.resolve(0).posAtIndex(index);
  if (!line.content.size) tr.replaceWith(start, start + line.nodeSize, lines);
  else tr.insert($at.index(0) < 2 ? start : start + line.nodeSize, lines);
  const first = index + (line.content.size && $at.index(0) >= 2 ? 1 : 0);
  const end = tr.doc.resolve(0).posAtIndex(first + lines.length);
  tr.setSelection(TextSelection.near(tr.doc.resolve(end - 1), -1));
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta(CHORD_EDIT, true));
  onChords(song.chords, first, lines.length);
  return true;
}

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

/** Tab goes to the next line and selects its words, ready to be replaced. */
const selectLine = (step: 1 | -1): Command => (state, dispatch) => {
  const { doc, selection } = state;
  let index = selection.$head.index(0) + step;
  while (index >= 0 && index < doc.childCount && (!doc.child(index).textContent.trim() || doc.child(index).attrs.kind === 'section')) index += step;
  if (index < 0 || index >= doc.childCount) return false;
  const start = doc.resolve(0).posAtIndex(index) + 1;
  dispatch?.(state.tr.setSelection(TextSelection.create(doc, start, start + doc.child(index).content.size)).scrollIntoView());
  return true;
};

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

const input = (onChords: OnChords) => new Plugin({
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
      if (!text) return false;
      return pasteChords(view, text, html, onChords) || pasteText(view, text);
    },
    clipboardTextSerializer: sliceToText,
  },
});

export const songPlugins = (extraKeys: Record<string, Command>, columnAfter: (line: number, inside: boolean) => number, onChords: OnChords) => [
  history(),
  chordKeeper,
  input(onChords),
  keymap({
    ...extraKeys,
    'Mod-z': undo,
    'Mod-y': redo,
    'Mod-Shift-z': redo,
    Enter: enter,
    'Shift-Enter': enter,
    'Mod-Enter': newColumn(columnAfter),
    Tab: selectLine(1),
    'Shift-Tab': selectLine(-1),
    Backspace: chainCommands(backspace, baseKeymap.Backspace),
    'Shift-Backspace': chainCommands(backspace, baseKeymap.Backspace),
    Delete: chainCommands(forwardDelete, baseKeymap.Delete),
  }),
  keymap(baseKeymap),
];
