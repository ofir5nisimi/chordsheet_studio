import { closeHistory, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import type { Node } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';
import { guessKey, keyName, normalizeChord, songUsesFlats, transposeChord } from '../music/chord';
import { chordType, FONT_MIN, lineType, newId, schema, settingsOf, type LineKind, type SongSettings } from '../song/schema';
import { columnLeft, columnWidth, flow, MARGIN, PAGE_H, PAGE_W } from './flow';
import { clusters, isRtlText, type Cluster } from './measure';
import { CHORD_EDIT, chordsIn, songPlugins, type ChordAt } from './plugins';

/** Space between pages on screen only. */
export const PAGE_GAP = 28;
export const pageTop = (page: number) => page * (PAGE_H + PAGE_GAP);
export const sheetHeight = (pages: number) => pageTop(pages) - PAGE_GAP;

/** Row heights as a multiple of the font size. */
const TEXT_ROW = 1.5;
const CHORD_ROW = 2.6;
const EMPTY_ROW = 1.2;
const SECTION_SPACE = 0.45;
/** Part of a row with chords, from its top, that belongs to the chords. */
const CHORD_BAND = 1.12;

const TITLE_ROW = 34;
const ARTIST_ROW = 22;
const HEADER_SPACE = 14;

/** A block of text and where it sits. All positions are sheet pixels at 100% zoom. */
export interface Box {
  pos: number;
  page: number;
  column: number;
  x: number;
  y: number;
  width: number;
  rows: number;
  rowHeight: number;
  hasChords: boolean;
  isLine: boolean;
}

export interface ChordBox {
  id: string;
  symbol: string;
  x: number;
  y: number;
}

export interface Layout {
  pages: number;
  boxes: Box[];
  chords: ChordBox[];
  headerHeight: number;
}

/** A spot above a row of text: the exact x that was pointed at. */
export interface Spot {
  pos: number;
  row: number;
  x: number;
  y: number;
}

export interface Picker {
  spot: Spot;
  editing: string | null;
  initial: string;
}

export type Mode = 'text' | 'chords';

export interface EditorSnapshot {
  doc: Node;
  settings: SongSettings;
  layout: Layout;
  mode: Mode;
  selectedChord: string | null;
  picker: Picker | null;
  canUndo: boolean;
  canRedo: boolean;
  lineKind: LineKind | null;
  songKey: string | null;
  usedChords: string[];
  canPasteChords: boolean;
}

/** Placement styles are ours, so the editor must not treat them as edits. */
class BlockView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: Node;
  constructor(node: Node, tag: string) {
    this.node = node;
    this.dom = this.contentDOM = document.createElement(tag);
    this.sync();
  }
  update(node: Node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.sync();
    return true;
  }
  private sync() {
    this.dom.className = `block ${this.node.type.name}`;
    if (this.node.type === lineType) {
      this.dom.dataset.kind = this.node.attrs.kind;
      this.dom.dataset.break = String(this.node.attrs.columnBreak);
    }
    this.dom.dataset.empty = String(!this.node.content.size);
  }
  ignoreMutation(m: MutationRecord | { type: 'selection'; target: globalThis.Node }) {
    return m.type === 'attributes' && m.target === this.dom;
  }
}

export class SheetEditor {
  readonly view: EditorView;
  private readonly sheet: HTMLElement;
  private readonly listeners = new Set<() => void>();
  private snapshot!: EditorSnapshot;
  private scale = 1;
  private mode: Mode = 'text';
  private selectedChord: string | null = null;
  private picker: Picker | null = null;
  private goalX: number | null = null;
  private copied: { symbol: string; distance: number }[][] = [];
  private placeholders = { title: '', artist: '', line: '' };

  /** `sheet` is the page surface. `host` is the element inside it that will hold the text. */
  constructor(sheet: HTMLElement, host: HTMLElement, doc: Node) {
    this.sheet = sheet;
    const block = (tag: string) => (node: Node) => new BlockView(node, tag);
    this.view = new EditorView(
      { mount: host },
      {
        state: this.createState(doc),
        nodeViews: { title: block('h1'), artist: block('h2'), line: block('p') },
        attributes: { spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', role: 'textbox', 'aria-multiline': 'true' },
      },
    );
    this.refresh();
  }

  private createState(doc: Node) {
    const vertical = (step: 1 | -1, extend: boolean): Command => () => this.moveVertically(step, extend);
    return EditorState.create({
      doc,
      selection: TextSelection.atStart(doc),
      plugins: [
        ...songPlugins({
          ArrowUp: vertical(-1, false),
          ArrowDown: vertical(1, false),
          'Shift-ArrowUp': vertical(-1, true),
          'Shift-ArrowDown': vertical(1, true),
          'Mod-k': () => this.openPickerAtCursor(),
        }),
        new Plugin({
          view: () => ({ update: () => this.refresh() }),
          props: {
            handleDOMEvents: {
              focus: () => (this.selectChord(null), false),
              mousedown: () => ((this.goalX = null), false),
              keydown: (_, e) => {
                if (!/^Arrow(Up|Down)$|^Shift$/.test(e.key)) this.goalX = null;
                return false;
              },
            },
          },
        }),
      ],
    });
  }

  destroy() {
    this.listeners.clear();
    this.view.destroy();
  }

  // ---- State for the interface -------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getSnapshot = () => this.snapshot;

  get doc() {
    return this.view.state.doc;
  }
  private get settings() {
    return settingsOf(this.doc);
  }

  load(doc: Node) {
    this.picker = null;
    this.selectedChord = null;
    this.view.updateState(this.createState(doc));
    this.refresh();
  }

  setScale(scale: number) {
    this.scale = scale;
    this.refresh();
  }

  setPlaceholders(placeholders: { title: string; artist: string; line: string }) {
    this.placeholders = placeholders;
    this.refresh();
  }

  setMode(mode: Mode) {
    this.mode = mode;
    this.picker = null;
    this.selectedChord = null;
    this.emit();
  }

  selectChord(id: string | null) {
    if (this.selectedChord === id) return;
    this.selectedChord = id;
    this.emit();
  }

  private emit(layout = this.snapshot.layout) {
    const { state } = this.view;
    const raw = chordsIn(state.doc).map((c) => c.symbol);
    const settings = settingsOf(state.doc);
    const flats = songUsesFlats(raw, settings.transpose);
    const shown = raw.map((s) => transposeChord(s, settings.transpose, flats));
    const key = guessKey(shown);
    const line = state.selection.$from.parent;
    this.snapshot = {
      doc: state.doc,
      settings,
      layout,
      mode: this.mode,
      selectedChord: this.selectedChord,
      picker: this.picker,
      canUndo: undoDepth(state) > 0,
      canRedo: redoDepth(state) > 0,
      lineKind: line.type === lineType ? line.attrs.kind : null,
      songKey: key && keyName(key),
      usedChords: [...new Set(shown)],
      canPasteChords: this.copied.length > 0,
    };
    this.listeners.forEach((l) => l());
  }

  // ---- Layout ------------------------------------------------------------------------------

  private refresh() {
    if (!this.view) return;
    this.emit(this.arrange(this.settings));
  }

  /** Places every block on the pages, then reads back where the chords' letters ended up. */
  private arrange(settings: SongSettings): Layout {
    const { fontSize, columns, dir, transpose } = settings;
    const root = this.view.dom as HTMLElement;
    const width = columnWidth(columns);
    const blocks: { dom: HTMLElement; node: Node; pos: number; rowHeight: number; space: number; hasChords: boolean }[] = [];
    root.dir = dir;
    root.style.fontSize = `${fontSize}px`;

    this.doc.forEach((node, pos) => {
      const dom = this.view.nodeDOM(pos) as HTMLElement;
      const isLine = node.type === lineType;
      const hasChords = isLine && node.rangeHasMark(0, node.content.size, chordType);
      const rowHeight = !isLine
        ? node.type.name === 'title' ? TITLE_ROW : ARTIST_ROW
        : fontSize * (hasChords ? CHORD_ROW : node.content.size ? TEXT_ROW : EMPTY_ROW);
      blocks.push({ dom, node, pos, rowHeight, hasChords, space: isLine && node.attrs.kind === 'section' ? fontSize * SECTION_SPACE : 0 });
      dom.style.width = `${isLine ? width : PAGE_W - 2 * MARGIN}px`;
      dom.style.lineHeight = `${rowHeight}px`;
      const hint = isLine ? (this.doc.childCount === 3 ? this.placeholders.line : '') : this.placeholders[node.type.name as 'title' | 'artist'];
      if (dom.dataset.placeholder !== hint) dom.dataset.placeholder = hint;
    });

    const rows = blocks.map((b) => Math.max(1, Math.round(b.dom.getBoundingClientRect().height / this.scale / b.rowHeight)));
    const headerHeight = rows[0] * TITLE_ROW + rows[1] * ARTIST_ROW + HEADER_SPACE;
    const { slots, pages } = flow(
      blocks.slice(2).map((b, i) => ({
        height: rows[i + 2] * b.rowHeight + b.space,
        columnBreak: b.node.attrs.columnBreak,
        keepWithNext: b.node.attrs.kind === 'section',
      })),
      columns,
      headerHeight,
    );

    const boxes = blocks.map((b, i): Box => {
      const base = { pos: b.pos, rows: rows[i], rowHeight: b.rowHeight, hasChords: b.hasChords };
      if (i < 2) {
        const y = MARGIN + (i ? rows[0] * TITLE_ROW : 0);
        return { ...base, page: 0, column: -1, x: MARGIN, y, width: PAGE_W - 2 * MARGIN, isLine: false };
      }
      const slot = slots[i - 2];
      return { ...base, page: slot.page, column: slot.column, x: columnLeft(slot.column, columns, dir), y: pageTop(slot.page) + slot.y + b.space, width, isLine: true };
    });
    boxes.forEach((box, i) => {
      const { style } = blocks[i].dom;
      style.left = `${box.x}px`;
      // Text is centred in its row by the browser. With chords it belongs at the bottom of the row.
      style.top = `${box.y + (box.hasChords ? (box.rowHeight - fontSize * TEXT_ROW) / 2 : 0)}px`;
    });
    root.style.height = `${sheetHeight(pages)}px`;

    const origin = this.sheet.getBoundingClientRect();
    const flats = songUsesFlats(chordsIn(this.doc).map((c) => c.symbol), transpose);
    const chords: ChordBox[] = [];
    blocks.forEach((b, i) => {
      if (!b.hasChords) return;
      const spans = b.dom.querySelectorAll<HTMLElement>('span[data-chord]');
      chordsIn(b.node).forEach((chord, n) => {
        const rect = spans[n]?.getClientRects()[0];
        if (!rect) return;
        const row = this.rowAt(boxes[i], (rect.top + rect.height / 2 - origin.top) / this.scale);
        chords.push({
          id: chord.id,
          symbol: transposeChord(chord.symbol, transpose, flats),
          x: (rect.left + rect.width / 2 - origin.left) / this.scale + chord.dx * fontSize,
          y: boxes[i].y + row * b.rowHeight,
        });
      });
    });
    return { pages, boxes, chords, headerHeight };
  }

  private rowAt = (box: Box, y: number) => Math.min(box.rows - 1, Math.max(0, Math.floor((y - box.y) / box.rowHeight)));

  // ---- Finding things under the pointer ------------------------------------------------------

  toSheet(clientX: number, clientY: number) {
    const origin = this.sheet.getBoundingClientRect();
    return { x: (clientX - origin.left) / this.scale, y: (clientY - origin.top) / this.scale };
  }

  /** The block nearest to a point, looking first at the column the point is in. */
  private boxAt(x: number, y: number, onlyLines: boolean): Box | null {
    let best: Box | null = null;
    let score = Infinity;
    for (const box of this.snapshot.layout.boxes) {
      if (onlyLines && !box.isLine) continue;
      const outside = (v: number, from: number, size: number) => Math.max(from - v, v - from - size, 0);
      const dy = outside(y, box.y, box.rows * box.rowHeight);
      const dx = outside(x, box.x, box.width);
      const s = dy + dx * 20;
      if (s < score) [best, score] = [box, s];
    }
    return best;
  }

  /** Where a chord would go for this point. Null when the point is not near a line. */
  spotAt(clientX: number, clientY: number): (Spot & { inBand: boolean }) | null {
    const { x, y } = this.toSheet(clientX, clientY);
    const box = this.boxAt(x, y, true);
    if (!box || y < box.y - 6 || y > box.y + box.rows * box.rowHeight + 10) return null;
    if (x < box.x - 12 || x > box.x + box.width + 12) return null;
    const row = this.rowAt(box, y);
    const top = box.y + row * box.rowHeight;
    const lift = box.hasChords ? 0 : this.settings.fontSize * (TEXT_ROW - CHORD_ROW);
    return { pos: box.pos, row, x, y: top + lift, inBand: box.hasChords && y - top < this.settings.fontSize * CHORD_BAND };
  }

  private boxOf = (pos: number) => this.snapshot.layout.boxes.find((b) => b.pos === pos)!;

  private rowClusters(box: Box, row: number): (Cluster & { left: number; right: number; center: number })[] {
    const origin = this.sheet.getBoundingClientRect();
    return clusters(this.view.nodeDOM(box.pos) as HTMLElement)
      .map((c) => {
        const left = (c.rect.left - origin.left) / this.scale;
        const right = (c.rect.right - origin.left) / this.scale;
        return { ...c, left, right, center: (left + right) / 2, row: this.rowAt(box, (c.rect.top + c.rect.height / 2 - origin.top) / this.scale) };
      })
      .filter((c) => c.row === row);
  }

  /** The cursor position in a row that is closest to x. */
  private cursorIn(box: Box, row: number, x: number): number {
    const start = box.pos + 1;
    const letters = this.rowClusters(box, row);
    if (!letters.length) return start;
    const near = letters.reduce((a, b) => (Math.abs(b.center - x) < Math.abs(a.center - x) ? b : a));
    const after = isRtlText(near.text, this.settings.dir === 'rtl') ? x < near.center : x > near.center;
    const lastInRow = near === letters[letters.length - 1] && row < box.rows - 1;
    return start + (after && !lastInRow ? near.to : near.from);
  }

  /** For clicks on empty paper: put the cursor in the nearest line. */
  focusNearest(clientX: number, clientY: number) {
    const { x, y } = this.toSheet(clientX, clientY);
    const box = this.boxAt(x, y, false);
    if (!box) return;
    this.setCursor(this.cursorIn(box, this.rowAt(box, y), x));
    this.view.focus();
  }

  private setCursor(head: number, anchor = head) {
    const { state } = this.view;
    this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, anchor, head)).scrollIntoView());
  }

  private moveVertically(step: 1 | -1, extend: boolean): boolean {
    const { selection } = this.view.state;
    const { boxes } = this.snapshot.layout;
    const index = boxes.findIndex((b) => b.pos === selection.$head.before(1));
    const box = boxes[index];
    const caret = this.view.coordsAtPos(selection.head);
    const at = this.toSheet(caret.left, (caret.top + caret.bottom) / 2);
    const goal = this.goalX ?? at.x - box.x;
    const row = this.rowAt(box, at.y) + step;
    let target = box;
    let targetRow = row;
    if (row < 0 || row >= box.rows) {
      target = boxes[index + step];
      if (!target) return false;
      targetRow = step > 0 ? 0 : target.rows - 1;
    }
    const head = this.cursorIn(target, targetRow, target.x + goal);
    this.setCursor(head, extend ? selection.anchor : head);
    this.goalX = goal;
    return true;
  }

  // ---- Chords ------------------------------------------------------------------------------

  private findChord = (id: string): ChordAt | undefined => chordsIn(this.doc).find((c) => c.id === id);

  openPicker(spot: Spot, editing: string | null = null) {
    const initial = editing ? (this.snapshot.layout.chords.find((c) => c.id === editing)?.symbol ?? '') : '';
    this.picker = { spot: { pos: spot.pos, row: spot.row, x: spot.x, y: spot.y }, editing, initial };
    this.selectedChord = editing;
    this.emit();
  }

  closePicker() {
    if (!this.picker) return;
    this.picker = null;
    this.emit();
  }

  editChord(id: string) {
    const chord = this.findChord(id);
    const box = chord && this.snapshot.layout.chords.find((c) => c.id === id);
    if (chord && box) this.openPicker({ pos: this.doc.resolve(chord.from).before(), row: 0, x: box.x, y: box.y }, id);
  }

  openPickerAtCursor(): boolean {
    const { $head } = this.view.state.selection;
    if ($head.parent.type !== lineType) return false;
    const box = this.boxOf($head.before());
    const caret = this.view.coordsAtPos($head.pos);
    const at = this.toSheet(caret.left, (caret.top + caret.bottom) / 2);
    const row = this.rowAt(box, at.y);
    const next = this.rowClusters(box, row).find((c) => c.from === $head.parentOffset);
    const existing = next && chordsIn(this.doc, box.pos + 1 + next.from, box.pos + 1 + next.to)[0];
    if (existing) this.editChord(existing.id);
    else {
      const lift = box.hasChords ? 0 : this.settings.fontSize * (TEXT_ROW - CHORD_ROW);
      this.openPicker({ pos: box.pos, row, x: next?.center ?? at.x, y: box.y + row * box.rowHeight + lift });
    }
    return true;
  }

  /** Turns a chord as shown on the page into the one stored in the song's original key. */
  private toStored(shown: string): string {
    const symbol = normalizeChord(shown);
    const { transpose } = this.settings;
    return transpose ? transposeChord(symbol, -transpose, songUsesFlats(chordsIn(this.doc).map((c) => c.symbol), 0)) : symbol;
  }

  /** Confirms the picker: adds a chord at the exact spot, or changes the one being edited. */
  commitPicker(shown: string) {
    const { picker } = this;
    if (!picker) return;
    this.picker = null;
    if (!shown.trim()) return this.emit();
    if (picker.editing) {
      const chord = this.findChord(picker.editing);
      if (!chord || shown === picker.initial) return this.emit();
      const tr = this.view.state.tr.addMark(chord.from, chord.to, chordType.create({ id: chord.id, dx: chord.dx, symbol: this.toStored(shown) }));
      this.dispatchChords(tr);
    } else this.placeChord(picker.spot, { id: newId(), symbol: this.toStored(shown) });
  }

  private dispatchChords(tr: Transaction, joinWith?: Transaction) {
    tr.setMeta(CHORD_EDIT, true);
    this.view.dispatch(joinWith ? tr.setMeta('appendedTransaction', joinWith) : closeHistory(tr));
  }

  /**
   * Ties a chord to the letter under x and keeps the remaining distance, so it is drawn exactly at x.
   * Past the end of the text, spaces are added to give it something to hold on to.
   */
  private placeChord(spot: Spot, chord: { id: string; symbol: string }, joinWith?: Transaction): Transaction {
    const { fontSize, dir } = this.settings;
    const box = this.boxOf(spot.pos);
    const tr = this.view.state.tr;
    const old = this.findChord(chord.id);
    if (old) tr.removeMark(old.from, old.to, chordType);

    const start = box.pos + 1;
    const letters = this.rowClusters(box, spot.row);
    const free = letters.filter((c) => !tr.doc.rangeHasMark(start + c.from, start + c.to, chordType));
    const rtl = dir === 'rtl';
    const edge = letters.length
      ? rtl ? Math.min(...letters.map((c) => c.left)) : Math.max(...letters.map((c) => c.right))
      : rtl ? box.x + box.width : box.x;
    const beyond = rtl ? edge - spot.x : spot.x - edge;
    const space = this.spaceWidth();
    const room = Math.floor((rtl ? edge - box.x : box.x + box.width - edge) / space);
    let anchor: { from: number; to: number; center: number };

    if (spot.row === box.rows - 1 && (!free.length || (beyond > space / 2 && room > 0))) {
      const count = Math.max(1, Math.min(room, Math.ceil(beyond / space)));
      const end = start + tr.doc.nodeAt(box.pos)!.content.size;
      tr.insert(end, schema.text(' '.repeat(count)));
      anchor = { from: end + count - 1, to: end + count, center: edge + (rtl ? -1 : 1) * (count - 0.5) * space };
    } else {
      const pool = free.length ? free : letters;
      const near = pool.reduce((a, b) => (Math.abs(b.center - spot.x) < Math.abs(a.center - spot.x) ? b : a));
      anchor = { from: start + near.from, to: start + near.to, center: near.center };
    }
    const dx = Math.round(((spot.x - anchor.center) / fontSize) * 1000) / 1000;
    tr.addMark(anchor.from, anchor.to, chordType.create({ ...chord, dx }));
    if (old) this.trimPadding(tr, tr.mapping.map(old.from, -1));
    this.dispatchChords(tr, joinWith);
    return tr;
  }

  private spaceWidth(): number {
    const probe = document.createElement('p');
    probe.className = 'block line';
    probe.style.cssText = 'width:auto;visibility:hidden';
    probe.textContent = '.' + ' '.repeat(50) + '.';
    this.view.dom.parentElement!.append(probe);
    probe.style.fontSize = `${this.settings.fontSize}px`;
    const c = clusters(probe);
    const width = Math.abs(c[41].rect.left - c[1].rect.left) / 40 / this.scale;
    probe.remove();
    return width;
  }

  /** Removes spaces that were only there to hold a chord that is now gone. */
  private trimPadding(tr: Transaction, pos: number) {
    const $pos = tr.doc.resolve(pos);
    if ($pos.parent.type !== lineType) return;
    const text = $pos.parent.textContent;
    const lastChord = Math.max(0, ...chordsIn(tr.doc, $pos.start(), $pos.end()).map((c) => c.to - $pos.start()));
    const keep = Math.max(text.trimEnd().length, lastChord);
    if (keep < text.length) tr.delete($pos.start() + keep, $pos.end());
  }

  moveChord(id: string, spot: Spot) {
    const chord = this.findChord(id);
    if (chord) this.placeChord(spot, { id, symbol: chord.symbol });
  }

  /** Moves a chord sideways by a number of page pixels. */
  nudgeChord(id: string, by: number) {
    const chord = this.findChord(id);
    const at = this.snapshot.layout.chords.find((c) => c.id === id);
    if (!chord || !at) return;
    const box = this.boxOf(this.doc.resolve(chord.from).before());
    this.moveChord(id, { pos: box.pos, row: this.rowAt(box, at.y + 1), x: at.x + by, y: at.y });
  }

  deleteChord(id: string) {
    const chord = this.findChord(id);
    if (!chord) return;
    const tr = this.view.state.tr.removeMark(chord.from, chord.to, chordType);
    this.trimPadding(tr, chord.from);
    this.selectedChord = null;
    this.dispatchChords(tr);
  }

  private selectedLines(): { pos: number; node: Node }[] {
    const { from, to } = this.view.state.selection;
    const found: { pos: number; node: Node }[] = [];
    this.doc.forEach((node, pos) => {
      if (node.type === lineType && pos < to && pos + node.nodeSize > from) found.push({ pos, node });
    });
    return found;
  }

  private startEdge = (box: Box) => (this.settings.dir === 'rtl' ? box.x + box.width : box.x);

  /** Remembers the chords of the selected lines, by distance from the start of the line. */
  copyChords(): number {
    const rows = this.selectedLines().map(({ pos, node }) => {
      const box = this.boxOf(pos);
      return chordsIn(node).flatMap((c) => {
        const at = this.snapshot.layout.chords.find((b) => b.id === c.id);
        return at && at.y < box.y + box.rowHeight / 2 ? [{ symbol: c.symbol, distance: Math.abs(at.x - this.startEdge(box)) / this.settings.fontSize }] : [];
      });
    });
    const withChords = rows.filter((r) => r.length);
    if (withChords.length) this.copied = withChords;
    this.emit();
    return withChords.length;
  }

  /** Puts the copied chords on the lines from the cursor on, skipping empty lines and section names. */
  pasteChords() {
    const first = this.selectedLines()[0];
    if (!first || !this.copied.length) return;
    const indexes: number[] = [];
    this.doc.forEach((node, pos, i) => {
      if (node.type === lineType && pos >= first.pos && node.attrs.kind === 'lyric' && (node.content.size || pos === first.pos)) indexes.push(i);
    });
    let group: Transaction | undefined;
    this.copied.slice(0, indexes.length).forEach((chords, n) => {
      const posOf = () => {
        let at = 0;
        for (let i = 0; i < indexes[n]; i++) at += this.doc.child(i).nodeSize;
        return at;
      };
      const pos = posOf();
      if (this.doc.child(indexes[n]).rangeHasMark(0, this.doc.child(indexes[n]).content.size, chordType)) {
        const tr = this.view.state.tr.removeMark(pos + 1, pos + 1 + this.doc.child(indexes[n]).content.size, chordType);
        this.dispatchChords(tr, group);
        group ??= tr;
      }
      for (const { symbol, distance } of chords) {
        const box = this.boxOf(posOf());
        const x = this.startEdge(box) + (this.settings.dir === 'rtl' ? -1 : 1) * distance * this.settings.fontSize;
        const tr = this.placeChord({ pos: box.pos, row: 0, x, y: box.y }, { id: newId(), symbol }, group);
        group ??= tr;
      }
    });
  }

  // ---- Song commands -------------------------------------------------------------------------

  undo = () => undo(this.view.state, this.view.dispatch);
  redo = () => redo(this.view.state, this.view.dispatch);

  set(changes: Partial<SongSettings>) {
    const tr = closeHistory(this.view.state.tr);
    for (const [name, value] of Object.entries(changes)) tr.setDocAttribute(name, value);
    this.view.dispatch(tr);
  }

  toggleSection() {
    const lines = this.selectedLines();
    if (!lines.length) return;
    const kind = lines[0].node.attrs.kind === 'section' ? 'lyric' : 'section';
    const tr = closeHistory(this.view.state.tr);
    lines.forEach(({ pos }) => tr.setNodeAttribute(pos, 'kind', kind));
    this.view.dispatch(tr);
    this.view.focus();
  }

  /** Adds a section name above the current line, or on it when it is empty. */
  insertSection(name: string) {
    const lines = this.selectedLines();
    const { pos, node } = lines[0] ?? { pos: this.doc.child(0).nodeSize + this.doc.child(1).nodeSize, node: this.doc.child(2) };
    const tr = closeHistory(this.view.state.tr);
    const section = lineType.create({ kind: 'section', columnBreak: node.attrs.columnBreak }, schema.text(name));
    if (node.content.size) {
      if (node.attrs.columnBreak) tr.setNodeAttribute(pos, 'columnBreak', false);
      tr.insert(pos, section);
      tr.setSelection(TextSelection.create(tr.doc, pos + section.nodeSize + 1));
    } else {
      const isLast = pos + node.nodeSize === this.doc.content.size;
      tr.replaceWith(pos, pos + node.nodeSize, isLast ? [section, lineType.create()] : section);
      tr.setSelection(TextSelection.create(tr.doc, pos + section.nodeSize + 1));
    }
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  /** Finds the largest font, up to the current one, that fits the song on one page. */
  fitOnePage(): boolean {
    const { settings } = this;
    let size = settings.fontSize;
    while (size > FONT_MIN && this.arrange({ ...settings, fontSize: size }).pages > 1) size -= 0.5;
    const fits = this.arrange({ ...settings, fontSize: size }).pages === 1;
    if (fits && size !== settings.fontSize) this.set({ fontSize: size });
    else this.refresh();
    return fits;
  }
}
