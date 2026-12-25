import { closeHistory, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import type { Node } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';
import { guessKey, keyName, normalizeChord, songUsesFlats, transposeChord } from '../music/chord';
import { chordType, FONT_MIN, lineType, newId, schema, SPACING_MAX, settingsOf, type LineKind, type SongSettings, shiftOf } from '../song/schema';
import { columnLeft, columnWidth, flow, MARGIN, PAGE_H, PAGE_W, type Slot } from './flow';
import { clusters, isRtlText, type Cluster } from './measure';
import { CHORD_EDIT, CHORDS_HELD, chordsIn, songPlugins, type ChordAt } from './plugins';

/** Space between pages on screen only. */
export const PAGE_GAP = 28;
export const pageTop = (page: number) => page * (PAGE_H + PAGE_GAP);
export const sheetHeight = (pages: number) => pageTop(pages) - PAGE_GAP;

/** Row heights as a multiple of the font size. */
const TEXT_ROW = 1.5;
/** Room for chords above the words. An even number of pixels, so the browser's rounding never shifts the words. */
const chordSpace = (fontSize: number) => 2 * Math.round(fontSize * 0.55);
/** Also the height of a line with chords and no words, so putting chords on an empty line moves nothing. */
const EMPTY_ROW = 1.9;
/** Chords without words sit at the bottom of their row, close to the line below. */
const CHORDS_ONLY_DROP = 0.5;
const SECTION_SPACE = 0.45;
/** Letters of the chords, as a multiple of the font size. */
export const CHORD_SIZE = 0.95;
/** Part of a row with chords, from its top, that belongs to the chords. */
const CHORD_BAND = 1.12;

const TITLE_ROW = 34;
const ARTIST_ROW = 22;
const HEADER_SPACE = 14;
/** Room for the new column label when columns are shown one below the other. */
const READING_BREAK = 26;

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
  hasWords: boolean;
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
  /** False for the single wide column that small screens show instead of the pages. */
  paper: boolean;
  width: number;
  height: number;
}

/** One column that fills a small screen, in sheet pixels. */
export interface Reading {
  width: number;
  margin: number;
  top: number;
  minHeight: number;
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

interface Place {
  row: number;
  distance: number;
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
  /** Position of the line the cursor is in. */
  cursorLine: number | null;
  /** The lines the text selection touches. */
  selected: number[];
  /** The key that is heard. */
  songKey: string | null;
  /** The key of the chords on the page, which is another one when there is a capo. */
  playedKey: string | null;
  usedChords: string[];
  canPasteChords: boolean;
  canPasteSection: boolean;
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
      this.dom.style.letterSpacing = this.node.attrs.spacing ? `${this.node.attrs.spacing}em` : '';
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
  private reading: Reading | null = null;
  private counted: { doc: Node; layout: Layout } | null = null;
  private mode: Mode = 'text';
  private selectedChord: string | null = null;
  private picker: Picker | null = null;
  private goalX: number | null = null;
  private copied: ({ symbol: string } & Place)[][] = [];
  private copiedSection: { name: string | null; lines: Node[]; gap: number } | null = null;
  /** Chords whose words are being replaced, by distance from the start of the line, in ems. */
  private readonly held = new Map<string, Place>();
  /** The same for all chords of the line being edited, from before its first change. */
  private lineStart: Map<string, Place> | null = null;
  private settling = false;
  private placeholders = { title: '', artist: '', line: '' };

  /** `sheet` is the page surface. `host` is the element inside it that will hold the text. */
  constructor(sheet: HTMLElement, host: HTMLElement, doc: Node) {
    this.sheet = sheet;
    const block = (tag: string) => (node: Node) => new BlockView(node, tag);
    this.view = new EditorView(
      { mount: host },
      {
        state: this.createState(doc),
        dispatchTransaction: (tr) => this.dispatch(tr),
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
          'Mod-a': (state, dispatch) => {
            // From letter to letter, so that every selection has a line at both ends.
            dispatch?.(state.tr.setSelection(TextSelection.between(state.doc.resolve(1), state.doc.resolve(state.doc.content.size - 1))));
            return true;
          },
          'Mod-k': () => this.openPickerAtCursor(),
        }, this.columnAfter, (chords, first, count) => {
          this.loosen(first, count);
          this.chordsPasted?.(chords);
        }),
        new Plugin({
          view: () => ({ update: () => this.refresh() }),
          props: {
            handleDOMEvents: {
              focus: () => (this.selectChord(null), false),
              mousedown: () => ((this.goalX = null), false),
              compositionend: () => (setTimeout(() => this.view.isDestroyed || this.settleHeld(this.view.state.tr), 60), false),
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

  private chordsPasted: ((chords: number) => void) | null = null;
  /** The listener gets the number of chords found in pasted text. */
  onChordsPasted(listener: (chords: number) => void) {
    this.chordsPasted = listener;
  }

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
    this.held.clear();
    this.lineStart = null;
    this.view.updateState(this.createState(doc));
    this.refresh();
  }

  /** `reading` replaces the pages with one column. Print and PDF are always made from the pages. */
  setView(scale: number, reading: Reading | null) {
    this.scale = scale;
    this.reading = reading;
    this.refresh();
  }

  /** Where everything is on the printed pages, also while the pages are not shown. */
  onPaper = (): Layout => {
    if (!this.reading) return this.snapshot.layout;
    if (this.counted?.doc !== this.doc) {
      this.counted = { doc: this.doc, layout: this.arrange(this.settings, true) };
      this.arrange(this.settings);
    }
    return this.counted.layout;
  };

  countPages = (): number => this.onPaper().pages;

  /** The printed column the cursor is in, counted from 0 over all pages. -1 in the title. */
  cursorColumn = (): number => {
    const box = this.onPaper().boxes[this.view.state.selection.$head.index(0)];
    return box?.isLine ? this.columnOf(box) : -1;
  };

  /** Keeps the cursor clear of what lies over the top and bottom of a phone screen. */
  setCovered(on: boolean) {
    this.view.setProps({ scrollMargin: on ? { top: 64, bottom: 84, left: 0, right: 0 } : 5, scrollThreshold: on ? { top: 56, bottom: 76, left: 0, right: 0 } : 0 });
  }

  setPlaceholders(placeholders: { title: string; artist: string; line: string }) {
    this.placeholders = placeholders;
    this.refresh();
  }

  /** Whether a tap on the text opens the keyboard of a touch screen. */
  setKeyboard(on: boolean) {
    this.view.dom.inputMode = on ? 'text' : 'none';
  }

  /** While the song is played it can not be changed by mistake. */
  setLocked(on: boolean) {
    this.view.setProps({ editable: () => !on });
    if (on) this.view.dom.blur();
  }

  /** Kept with the song, but not something to undo. */
  setSpeed(speed: number) {
    this.view.dispatch(this.view.state.tr.setDocAttribute('speed', speed).setMeta('addToHistory', false));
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
    const shift = shiftOf(settings);
    const flats = songUsesFlats(raw, shift);
    const shown = raw.map((s) => transposeChord(s, shift, flats));
    const played = guessKey(shown);
    const key = played && { ...played, tonic: (played.tonic + settings.capo) % 12 };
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
      cursorLine: line.type === lineType ? state.selection.$from.before() : null,
      selected: this.selectedLines().map((l) => l.pos),
      songKey: key && keyName(key),
      playedKey: played && keyName(played),
      usedChords: [...new Set(shown)].filter((s) => /[\p{L}\p{N}]/u.test(s)),
      canPasteChords: this.copied.length > 0,
      canPasteSection: this.copiedSection !== null,
    };
    this.listeners.forEach((l) => l());
  }

  // ---- Layout ------------------------------------------------------------------------------

  private refresh() {
    if (!this.view) return;
    this.counted = null;
    this.emit(this.arrange(this.settings));
  }

  /** Places every block on the pages, then reads back where the chords' letters ended up. */
  private arrange(settings: SongSettings, paper = !this.reading): Layout {
    const { fontSize, columns, dir } = settings;
    const shift = shiftOf(settings);
    const root = this.view.dom as HTMLElement;
    const { reading } = this;
    const margin = paper ? MARGIN : reading!.margin;
    const top = paper ? MARGIN : reading!.top;
    const fullWidth = (paper ? PAGE_W : reading!.width) - 2 * margin;
    const width = paper ? columnWidth(columns) : fullWidth;
    const blocks: { dom: HTMLElement; node: Node; pos: number; rowHeight: number; space: number; hasChords: boolean; hasWords: boolean }[] = [];
    root.dir = dir;
    root.style.fontSize = `${fontSize}px`;

    this.doc.forEach((node, pos, i) => {
      const dom = this.view.nodeDOM(pos) as HTMLElement;
      const isLine = node.type === lineType;
      const hasChords = isLine && node.rangeHasMark(0, node.content.size, chordType);
      const hasWords = node.textContent.trim() !== '';
      const next = this.doc.maybeChild(i + 1);
      // An empty line gives its space to the chords of the line below it, so adding them moves nothing either.
      const givesSpace = !node.content.size && next?.textContent.trim() && !next.attrs.columnBreak && next.rangeHasMark(0, next.content.size, chordType);
      const rowHeight = !isLine
        ? node.type.name === 'title' ? TITLE_ROW : ARTIST_ROW
        : !hasWords && (hasChords || !node.content.size)
          ? fontSize * EMPTY_ROW - (givesSpace ? chordSpace(fontSize) : 0)
          : fontSize * TEXT_ROW + (hasChords ? chordSpace(fontSize) : 0);
      blocks.push({ dom, node, pos, rowHeight, hasChords, hasWords, space: isLine && node.attrs.kind === 'section' ? fontSize * SECTION_SPACE : 0 });
      dom.style.width = `${isLine ? width : fullWidth}px`;
      dom.style.lineHeight = `${rowHeight}px`;
      const hint = isLine ? (this.doc.childCount === 3 ? this.placeholders.line : '') : this.placeholders[node.type.name as 'title' | 'artist'];
      if (dom.dataset.placeholder !== hint) dom.dataset.placeholder = hint;
    });

    const rows = blocks.map((b) => Math.max(1, Math.round(b.dom.getBoundingClientRect().height / this.scale / b.rowHeight)));
    const headerHeight = rows[0] * TITLE_ROW + rows[1] * ARTIST_ROW + HEADER_SPACE;
    const items = blocks.slice(2).map((b, i) => ({
      height: rows[i + 2] * b.rowHeight + b.space,
      columnBreak: b.node.attrs.columnBreak,
      breakColumn: b.node.attrs.breakColumn,
      gap: i && this.doc.child(i + 1).content.size ? fontSize * TEXT_ROW : 0,
      keepWithNext: b.node.attrs.kind === 'section',
    }));
    let bottom = top + headerHeight;
    const { slots, pages } = paper
      ? flow(items, columns, headerHeight)
      : {
          pages: 1,
          slots: items.map((item): Slot => {
            const y = bottom + (item.columnBreak ? READING_BREAK : 0);
            bottom = y + item.height;
            return { page: 0, column: 0, y };
          }),
        };

    const boxes = blocks.map((b, i): Box => {
      const base = { pos: b.pos, rows: rows[i], rowHeight: b.rowHeight, hasChords: b.hasChords, hasWords: b.hasWords };
      if (i < 2) {
        const y = top + (i ? rows[0] * TITLE_ROW : 0);
        return { ...base, page: 0, column: -1, x: margin, y, width: fullWidth, isLine: false };
      }
      const slot = slots[i - 2];
      return { ...base, page: slot.page, column: slot.column, x: paper ? columnLeft(slot.column, columns, dir) : margin, y: pageTop(slot.page) + slot.y + b.space, width, isLine: true };
    });
    boxes.forEach((box, i) => {
      const { style } = blocks[i].dom;
      // The space beside the first letter of a right-to-left line goes outside the column, so lines stay aligned.
      style.left = `${box.x + (dir === 'rtl' && box.isLine ? blocks[i].node.attrs.spacing * fontSize : 0)}px`;
      // Text is centred in its row by the browser. With chords it belongs at the bottom of the row.
      style.top = `${box.y + (box.hasChords && box.hasWords ? chordSpace(fontSize) / 2 : 0)}px`;
    });
    const height = paper ? sheetHeight(pages) : Math.max(bottom + 6 * fontSize, reading!.minHeight);
    root.style.height = `${height}px`;

    const origin = this.sheet.getBoundingClientRect();
    const flats = songUsesFlats(chordsIn(this.doc).map((c) => c.symbol), shift);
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
          symbol: transposeChord(chord.symbol, shift, flats),
          x: (rect.left + rect.width / 2 - origin.left) / this.scale - (b.node.attrs.spacing * fontSize) / 2 + chord.dx * fontSize,
          y: boxes[i].y + row * b.rowHeight + (b.hasWords ? 0 : fontSize * CHORDS_ONLY_DROP),
        });
      });
    });
    return { pages, boxes, chords, headerHeight, paper, width: paper ? PAGE_W : reading!.width, height };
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

  /** The lower part of an empty line is where chords of the words below it go. */
  private wordsBelow(box: Box, y: number): Box {
    const { boxes } = this.snapshot.layout;
    const next = boxes[boxes.indexOf(box) + 1];
    const takes = !box.hasWords && !box.hasChords && next?.hasWords && next.column === box.column && next.page === box.page && y > next.y + this.liftOf(next);
    return takes && this.doc.nodeAt(next.pos)!.attrs.kind === 'lyric' ? next : box;
  }

  /** Where a chord would go for this point. Null when the point is not near a line. */
  spotAt(clientX: number, clientY: number): (Spot & { inBand: boolean; line: number }) | null {
    const { x, y } = this.toSheet(clientX, clientY);
    const pointed = this.boxAt(x, y, true);
    const box = pointed && this.wordsBelow(pointed, y);
    if (!box || y < box.y + Math.min(0, this.liftOf(box)) - 6 || y > box.y + box.rows * box.rowHeight + 10) return null;
    if (x < box.x - 12 || x > box.x + box.width + 12) return null;
    const row = this.rowAt(box, y);
    const top = box.y + row * box.rowHeight;
    const lift = this.liftOf(box);
    return { pos: box.pos, row, x, y: top + lift, line: pointed.pos, inBand: box.hasChords && box.hasWords && y - top < this.settings.fontSize * CHORD_BAND };
  }

  /** From the top of a row to its chords. Above the row while a line with words has not made room for chords yet. */
  private liftOf = (box: Box) => (!box.hasWords ? this.settings.fontSize * CHORDS_ONLY_DROP : box.hasChords ? 0 : -chordSpace(this.settings.fontSize));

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

  /** The empty column under a point, counted from the last column that has text. 0 when there is none. */
  private emptyColumnAt(x: number, y: number): number {
    const { columns, dir } = this.settings;
    const { boxes, headerHeight, paper } = this.snapshot.layout;
    if (!paper) return 0;
    const last = boxes[boxes.length - 1];
    const top = pageTop(last.page) + MARGIN + (last.page ? 0 : headerHeight);
    if (y < top - 4 || y > pageTop(last.page) + PAGE_H) return 0;
    for (let c = last.column + 1; c < columns; c++) {
      const left = columnLeft(c, columns, dir);
      if (x >= left - 4 && x <= left + columnWidth(columns) + 4) return c - last.column;
    }
    return 0;
  }

  /** Column of a line on the paper, counted from 0 over all pages. */
  private columnOf = (box: Box) => box.page * this.settings.columns + box.column;

  /** The column that a break inside a line, or before it, leads to. A line that starts its column is already there. */
  private columnAfter = (line: number, inside: boolean): number => {
    const { boxes } = this.onPaper();
    const index = boxes.findIndex((b) => b.pos === line);
    if (index < 2) return 0;
    const column = this.columnOf(boxes[index]);
    return !inside && index > 2 && this.columnOf(boxes[index - 1]) < column ? column : column + 1;
  };

  /** For clicks in a column that has no text yet: start writing there, even if the column before it is not full. */
  startColumn(clientX: number, clientY: number): boolean {
    const { x, y } = this.toSheet(clientX, clientY);
    const missing = this.emptyColumnAt(x, y);
    if (missing) this.addColumns(missing);
    return missing > 0;
  }

  /** Moves the cursor to a printed column, counted from 0 over all pages. A column without text is started. */
  goToColumn(column: number) {
    if (this.cursorColumn() === column) return this.view.focus();
    const { boxes } = this.onPaper();
    const missing = column - this.columnOf(boxes[boxes.length - 1]);
    if (missing > 0) return this.addColumns(missing);
    const line = boxes.filter((b) => b.isLine && this.columnOf(b) <= column).pop()!.pos;
    this.setCursor(line + 1 + this.doc.nodeAt(line)!.content.size);
    this.view.focus();
  }

  private addColumns(missing: number) {
    const { doc } = this;
    const tr = closeHistory(this.view.state.tr);
    const last = doc.lastChild!;
    let column = this.columnOf(this.onPaper().boxes[doc.childCount - 1]);
    // An empty line left at the end moves to the new column, instead of staying behind.
    if (!last.content.size && !last.attrs.columnBreak && doc.childCount > 3) {
      const at = doc.content.size - last.nodeSize;
      tr.setNodeAttribute(at, 'columnBreak', true).setNodeAttribute(at, 'breakColumn', ++column);
      missing--;
    }
    for (; missing > 0; missing--) tr.insert(tr.doc.content.size, lineType.create({ columnBreak: true, breakColumn: ++column }));
    tr.setSelection(TextSelection.atEnd(tr.doc));
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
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

  /** Selects the line under the pointer and asks for a chord at that exact point. */
  openPickerAt(clientX: number, clientY: number) {
    const pointed = this.spotAt(clientX, clientY);
    if (!pointed) return;
    const { state } = this.view;
    const cursor = this.cursorIn(this.boxOf(pointed.pos), pointed.row, pointed.x);
    this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, cursor)));
    // Leaving the line before can change it, so the spot is read again.
    this.openPicker(this.spotAt(clientX, clientY) ?? pointed);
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
      const lift = this.liftOf(box);
      this.openPicker({ pos: box.pos, row, x: next?.center ?? at.x, y: box.y + row * box.rowHeight + lift });
    }
    return true;
  }

  /** Turns a chord as shown on the page into the one stored in the song's original key. */
  private toStored(shown: string): string {
    const symbol = normalizeChord(shown);
    const shift = shiftOf(this.settings);
    return shift ? transposeChord(symbol, -shift, songUsesFlats(chordsIn(this.doc).map((c) => c.symbol), 0)) : symbol;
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
   * Ties each chord to the letter under its x and keeps the remaining distance, so it is drawn exactly at x.
   * Past the end of the text, spaces are added to give it something to hold on to.
   * `length` is how much of the line's text is still there in `tr`.
   */
  private anchorChords(tr: Transaction, box: Box, chords: { id: string; symbol: string; row: number; x: number }[], length = Infinity) {
    const { fontSize, dir } = this.settings;
    const rtl = dir === 'rtl';
    const start = box.pos + 1;
    const space = this.spaceWidth();
    const gap = tr.doc.nodeAt(box.pos)!.attrs.spacing * fontSize;
    const step = space + gap;
    const rows = new Map<number, { from: number; to: number; left: number; right: number; center: number }[]>();
    for (const { id, symbol, row, x } of chords) {
      if (!rows.has(row)) rows.set(row, this.rowClusters(box, row).filter((c) => c.to <= length));
      const letters = rows.get(row)!;
      const free = letters.filter((c) => !tr.doc.rangeHasMark(start + c.from, start + c.to, chordType));
      const edge = letters.length
        ? rtl ? Math.min(...letters.map((c) => c.left)) : Math.max(...letters.map((c) => c.right))
        : rtl ? box.x + box.width + gap : box.x - gap;
      const beyond = rtl ? edge - x : x - edge;
      const room = Math.floor((rtl ? edge - box.x : box.x + box.width - edge) / step);
      let anchor;
      if (row === box.rows - 1 && (!free.length || (beyond > space / 2 && room > 0))) {
        const count = Math.max(1, Math.min(room, Math.ceil(beyond / step)));
        const size = tr.doc.nodeAt(box.pos)!.content.size;
        tr.insert(start + size, schema.text(' '.repeat(count)));
        for (let i = 0; i < count; i++) {
          const near = edge + (rtl ? -1 : 1) * (i * step + gap);
          const far = near + (rtl ? -1 : 1) * space;
          letters.push({ from: size + i, to: size + i + 1, left: Math.min(near, far), right: Math.max(near, far), center: (near + far) / 2 });
        }
        anchor = letters[letters.length - 1];
      } else anchor = (free.length ? free : letters).reduce((a, b) => (Math.abs(b.center - x) < Math.abs(a.center - x) ? b : a));
      const dx = Math.round(((x - anchor.center) / fontSize) * 1000) / 1000;
      tr.addMark(start + anchor.from, start + anchor.to, chordType.create({ id, symbol, dx }));
    }
  }

  private placeChord(spot: Spot, chord: { id: string; symbol: string }, joinWith?: Transaction): Transaction {
    const tr = this.view.state.tr;
    const old = this.findChord(chord.id);
    if (old) tr.removeMark(old.from, old.to, chordType);
    this.anchorChords(tr, this.boxOf(spot.pos), [{ ...chord, row: spot.row, x: spot.x }]);
    if (old) this.trimPadding(tr, tr.mapping.map(old.from, -1));
    this.dispatchChords(tr, joinWith);
    return tr;
  }

  // ---- New words under the same chords -----------------------------------------------------

  private dispatch(tr: Transaction) {
    const before = this.snapshot;
    const lineBefore = this.view.state.selection.$head.index(0);
    if (tr.docChanged && !this.settling) this.lineStart ??= this.placesIn(before, lineBefore);
    const { state, transactions } = this.view.state.applyTransaction(tr);
    const onPurpose = transactions.some((t) => t.getMeta(CHORD_EDIT) || t.getMeta('history$'));
    if (!this.settling) {
      if (onPurpose) this.held.clear();
      if (onPurpose || state.selection.$head.index(0) !== lineBefore) this.lineStart = null;
    }
    if (tr.docChanged && !this.settling && !onPurpose && state.doc.childCount === before.doc.childCount) {
      // Chords past the last word belong to a place on the paper, so writing more words must not push them.
      const line = before.doc.child(lineBefore);
      const words = line.textContent.trimEnd().length;
      const places = this.placesIn(before, lineBefore);
      for (const { id, from } of chordsIn(line)) if (from >= words && places.has(id) && !this.held.has(id)) this.held.set(id, places.get(id)!);
    }
    const ids = transactions.flatMap((t) => (t.getMeta(CHORDS_HELD) as string[] | undefined) ?? []);
    for (const id of ids) {
      const chord = this.findChord(id);
      if (!chord || this.held.has(id)) continue;
      const place = this.placesIn(before, this.doc.resolve(chord.from).index(0)).get(id);
      if (place) this.held.set(id, place);
    }
    const cursorBefore = this.view.state.selection.head;
    this.view.updateState(state);
    this.settleHeld(tr);
    if (!tr.docChanged) this.leavePadding(cursorBefore);
  }

  /** The spaces that hold chords past the last word are not text, so the cursor does not stop in them. */
  private leavePadding(cursorBefore: number) {
    const { doc, selection } = this.view.state;
    const { $head, head, empty } = selection;
    const line = $head.parent;
    if (!empty || line.type !== lineType) return;
    const words = line.textContent.trimEnd().length;
    if ($head.parentOffset <= words || !chordsIn(line).some((c) => c.from >= words)) return;
    const end = $head.start() + words;
    const forward = cursorBefore === end && head === end + 1 && $head.after() < doc.content.size;
    this.setCursor(forward ? $head.after() + 1 : end);
  }

  /** Padding must stay after the cursor. Changes in earlier lines move the cursor along. */
  private keepCursor(tr: Transaction) {
    const { doc, selection } = this.view.state;
    const at = (pos: number) => {
      const $pos = doc.resolve(pos);
      const index = $pos.index(0);
      return tr.doc.resolve(0).posAtIndex(index) + 1 + Math.min($pos.parentOffset, tr.doc.child(index).content.size);
    };
    tr.setSelection(TextSelection.create(tr.doc, at(selection.anchor), at(selection.head)));
  }

  /** Where the chords of a line are, by distance from its start in ems. */
  private placesIn({ doc, layout, settings }: EditorSnapshot, index: number) {
    const places = new Map<string, Place>();
    const box = layout.boxes[index];
    for (const { id } of chordsIn(doc.child(index))) {
      const at = layout.chords.find((c) => c.id === id);
      if (at) places.set(id, { row: this.rowAt(box, at.y + 1), distance: Math.abs(at.x - this.startEdge(box)) / settings.fontSize });
    }
    return places;
  }

  /**
   * While the words of a line are being replaced, its chords stay where they were on the paper.
   * Each settles on the letter that ends up under it, and from then on follows that letter.
   */
  private settleHeld(cause: Transaction) {
    if (this.settling || !this.held.size || this.view.composing) return;
    const { state } = this.view;
    const { anchor, head, $head } = state.selection;
    const { fontSize, dir } = this.settings;
    // A line that was emptied gets all its chords back where they were, however the words were erased.
    const line = $head.parent;
    if (this.lineStart && line.type === lineType && !line.textContent.trim()) {
      for (const { id } of chordsIn(line)) this.held.set(id, this.lineStart.get(id) ?? this.held.get(id)!);
    }
    const lines = new Map<number, ChordAt[]>();
    for (const chord of chordsIn(state.doc)) {
      if (!this.held.has(chord.id)) continue;
      const pos = state.doc.resolve(chord.from).before();
      lines.set(pos, [...(lines.get(pos) ?? []), chord]);
    }
    const tr = state.tr;
    // From the last line up, so that earlier positions stay valid.
    for (const [pos, chords] of [...lines].sort((a, b) => b[0] - a[0])) {
      const box = this.boxOf(pos);
      const start = pos + 1;
      const text = state.doc.nodeAt(pos)!.textContent;
      const cursor = $head.before(1) === pos ? Math.max(anchor, head) - start : 0;
      chords.forEach((c) => tr.removeMark(c.from, c.to, chordType));
      const others = chordsIn(tr.doc, start, start + text.length).map((c) => c.to - start);
      const length = Math.max(cursor, text.trimEnd().length, ...others);
      if (length < text.length) tr.delete(start + length, start + text.length);
      const placed = chords.map((c) => {
        const { row, distance } = this.held.get(c.id)!;
        return { id: c.id, symbol: c.symbol, row: Math.min(row, box.rows - 1), x: this.startEdge(box) + (dir === 'rtl' ? -1 : 1) * distance * fontSize, distance };
      });
      this.anchorChords(tr, box, placed.sort((a, b) => a.row - b.row || a.distance - b.distance), length);
      if ($head.before(1) !== pos) chords.forEach((c) => this.held.delete(c.id));
    }
    if (tr.doc.eq(state.doc)) return;
    this.keepCursor(tr);
    this.settling = true;
    this.dispatchChords(tr, cause);
    this.settling = false;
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

  /** Remembers the chords of one line, or of the selected lines, by distance from the start of the line. */
  copyChords(line?: number): number {
    const lines = line === undefined ? this.selectedLines() : [{ pos: line, node: this.doc.nodeAt(line)! }];
    const rows = lines.map(({ pos, node }) => {
      const places = this.placesIn(this.snapshot, this.doc.resolve(pos).index(0));
      return chordsIn(node).flatMap((c) => (places.has(c.id) ? [{ symbol: c.symbol, ...places.get(c.id)! }] : []));
    });
    const withChords = rows.filter((r) => r.length);
    if (withChords.length) this.copied = withChords;
    this.emit();
    return withChords.length;
  }

  /** Puts the copied chords on this line and the ones after it, skipping empty lines and section names. */
  pasteChords(line = this.selectedLines()[0]?.pos) {
    if (line === undefined || !this.copied.length) return;
    const targets: { pos: number; node: Node }[] = [];
    this.doc.forEach((node, pos) => {
      if (node.type === lineType && pos >= line && node.attrs.kind === 'lyric' && (node.content.size || pos === line)) targets.push({ pos, node });
    });
    const { fontSize, dir } = this.settings;
    const tr = this.view.state.tr;
    // From the last line up, so that earlier positions stay valid.
    for (const [n, { pos, node }] of [...targets.slice(0, this.copied.length).entries()].reverse()) {
      const box = this.boxOf(pos);
      const text = node.textContent;
      tr.removeMark(pos + 1, pos + 1 + text.length, chordType);
      // Spaces that only held the previous chords go away with them.
      const length = node.rangeHasMark(0, text.length, chordType) ? text.trimEnd().length : text.length;
      if (length < text.length) tr.delete(pos + 1 + length, pos + 1 + text.length);
      let last = 0;
      const chords = [...this.copied[n]].sort((a, b) => a.row - b.row || a.distance - b.distance).map(({ symbol, row, distance }) => {
        // A chord from a second row that this line does not have goes after the others.
        last = Math.min(row < box.rows ? distance : Math.max(distance, last + 3), box.width / fontSize);
        return { id: newId(), symbol, row: Math.min(row, box.rows - 1), x: this.startEdge(box) + (dir === 'rtl' ? -1 : 1) * last * fontSize };
      });
      this.anchorChords(tr, box, chords, length);
    }
    this.keepCursor(tr);
    this.dispatchChords(tr);
  }

  /** Three chords or more that no word holds in place, as in an intro. */
  canSpreadChords(line: number): boolean {
    const node = this.doc.nodeAt(line)!;
    const words = node.textContent.trimEnd().length;
    const chords = chordsIn(node);
    return chords.length > 2 && chords.every((c) => c.from >= words);
  }

  /** The first and last chords of each line stay where they are. The ones between them get equal gaps, whatever their widths. */
  spreadChords(lines: number[]) {
    const { layout } = this.snapshot;
    const widthOf = this.chordWidths();
    const { tr } = this.view.state;
    // From the last line up, so that earlier positions stay valid.
    for (const pos of lines.filter((l) => this.canSpreadChords(l)).sort((a, b) => b - a)) {
      const box = this.boxOf(pos);
      const rows = new Map<number, { chord: ChordAt; x: number; width: number }[]>();
      for (const chord of chordsIn(this.doc.nodeAt(pos)!)) {
        const at = layout.chords.find((c) => c.id === chord.id);
        if (!at) continue;
        const row = this.rowAt(box, at.y + 1);
        rows.set(row, [...(rows.get(row) ?? []), { chord, x: at.x, width: widthOf(at.symbol) }]);
      }
      const moved: { id: string; symbol: string; row: number; x: number }[] = [];
      for (const [row, chords] of rows) {
        chords.sort((a, b) => a.x - b.x);
        const between = chords.slice(1, -1);
        const [first, last] = [chords[0], chords[chords.length - 1]];
        let edge = first.x + first.width / 2;
        const gap = (last.x - last.width / 2 - edge - between.reduce((sum, c) => sum + c.width, 0)) / (between.length + 1);
        for (const { chord, width } of between) {
          moved.push({ id: chord.id, symbol: chord.symbol, row, x: edge + gap + width / 2 });
          edge += gap + width;
          tr.removeMark(pos + 1 + chord.from, pos + 1 + chord.to, chordType);
        }
      }
      this.anchorChords(tr, box, moved);
    }
    if (tr.doc.eq(this.doc)) return;
    this.keepCursor(tr);
    this.dispatchChords(tr);
  }

  // ---- Sections ----------------------------------------------------------------------------

  /** The section around a line, as line numbers: from its name to the next name. Without names, up to the empty lines. */
  private sectionAt(pos: number) {
    const lines: { pos: number; node: Node }[] = [];
    this.doc.forEach((node, at) => node.type === lineType && lines.push({ pos: at, node }));
    const index = Math.max(0, lines.findIndex((l) => l.pos === pos));
    const isName = (i: number) => lines[i].node.attrs.kind === 'section';
    const isEmpty = (i: number) => !lines[i].node.content.size;
    let from = index;
    while (from > 0 && !isName(from)) from--;
    const named = isName(from);
    let to = index + 1;
    if (named) while (to < lines.length && !isName(to)) to++;
    else {
      from = index;
      while (from > 0 && !isEmpty(from - 1)) from--;
      while (to < lines.length && !isEmpty(to) && !isName(to)) to++;
      while (to < lines.length && isEmpty(to)) to++;
    }
    let end = to;
    while (end > from + 1 && isEmpty(end - 1)) end--;
    const after = to < lines.length ? lines[to].pos : this.doc.content.size;
    return { lines: lines.slice(from, end).map((l) => l.node), start: lines[from].pos, after, named, gap: to - end, isLast: to === lines.length };
  }

  private get cursorLine() {
    const { $head } = this.view.state.selection;
    return $head.parent.type === lineType ? $head.before() : this.snapshot.layout.boxes[2].pos;
  }

  /** Remembers a whole section, words and chords. Also works between songs. */
  copySection(pos = this.cursorLine) {
    const { lines, named, gap } = this.sectionAt(pos);
    this.copiedSection = { name: named ? lines[0].textContent : null, lines: named ? lines.slice(1) : lines, gap };
    this.emit();
  }

  /** "Verse 1" becomes the next free number. A name without a number stays as it is. */
  private nextName(name: string) {
    const [, base, number] = /^(.*?)(\d+)\s*$/.exec(name) ?? [];
    if (!number) return name;
    let last = 0;
    this.doc.forEach((node) => {
      const text = node.textContent;
      if (node.attrs.kind === 'section' && text.startsWith(base) && /^\d+\s*$/.test(text.slice(base.length))) last = Math.max(last, Number(text.slice(base.length)));
    });
    return base + (last + 1);
  }

  /**
   * Puts the copied section under a name that has nothing below it yet, or otherwise as a new section after this one.
   * The first line's words are then selected, ready to be replaced.
   */
  pasteSection(pos = this.cursorLine) {
    if (!this.copiedSection) return;
    const { name, lines, gap } = this.copiedSection;
    const target = this.sectionAt(pos);
    const empty = () => lineType.create();
    const copies = lines.map((line) => {
      const parts: Node[] = [];
      line.forEach((part) => {
        const chord = chordType.isInSet(part.marks);
        parts.push(chord ? part.mark([chordType.create({ ...chord.attrs, id: newId() })]) : part);
      });
      return lineType.create({ kind: line.attrs.kind, spacing: line.attrs.spacing }, parts);
    });
    const spacing = Math.max(target.gap, target.isLast ? 0 : gap);
    const below = Array.from({ length: target.isLast ? 0 : spacing }, empty);
    const tr = closeHistory(this.view.state.tr).setMeta(CHORD_EDIT, true);
    let at: number;
    let above = 0;
    if (target.named && target.lines.length === 1) {
      at = target.start + target.lines[0].nodeSize;
      tr.replaceWith(at, target.after, [...copies, ...below]);
    } else {
      at = target.after;
      const lead = target.gap || !gap ? [] : [empty()];
      const heading = name === null ? [] : [lineType.create({ kind: 'section' }, name ? schema.text(this.nextName(name)) : null)];
      above = lead.length + heading.length;
      tr.insert(at, [...lead, ...heading, ...copies, ...below]);
    }
    let index = tr.doc.resolve(at).index() + above;
    while (index < tr.doc.childCount - 1 && !tr.doc.child(index).textContent.trim()) index++;
    const start = tr.doc.resolve(0).posAtIndex(index) + 1;
    tr.setSelection(TextSelection.create(tr.doc, start, start + tr.doc.child(index).content.size));
    this.setMode('text');
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  duplicateSection(pos = this.cursorLine) {
    this.copySection(pos);
    this.pasteSection(pos);
  }

  deleteSection(pos = this.cursorLine) {
    const { start, after } = this.sectionAt(pos);
    const tr = closeHistory(this.view.state.tr).setMeta(CHORD_EDIT, true);
    const all = start === this.doc.child(0).nodeSize + this.doc.child(1).nodeSize && after === this.doc.content.size;
    if (all) tr.replaceWith(start, after, lineType.create());
    else tr.delete(start, after);
    this.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(start, tr.doc.content.size)))));
    this.view.focus();
  }

  // ---- Song commands -------------------------------------------------------------------------

  undo = () => undo(this.view.state, this.view.dispatch);
  redo = () => redo(this.view.state, this.view.dispatch);

  set(changes: Partial<SongSettings>) {
    const tr = closeHistory(this.view.state.tr);
    for (const [name, value] of Object.entries(changes)) tr.setDocAttribute(name, value);
    this.view.dispatch(tr);
  }

  /**
   * Sets the space between the letters of lines. Chords stay on their letters.
   * `joinWith` makes several small steps one undo.
   */
  setSpacing(lines: number[], spacing: number, joinWith?: Transaction): Transaction {
    const value = Math.round(Math.min(SPACING_MAX, Math.max(0, spacing)) * 100) / 100;
    const { tr } = this.view.state;
    for (const line of lines) tr.setNodeAttribute(line, 'spacing', value);
    this.dispatchChords(tr, joinWith);
    return tr;
  }

  /** Measures chords as they are drawn on the page. */
  private chordWidths() {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `700 ${this.settings.fontSize * CHORD_SIZE}px ${getComputedStyle(this.view.dom).fontFamily}`;
    ctx.fontKerning = 'none';
    return (symbol: string) => ctx.measureText(symbol).width;
  }

  /** Adds letter spacing to pasted lines whose chords would otherwise touch, only as much as they need. */
  loosen(first: number, count: number) {
    const { chords } = this.snapshot.layout;
    const { fontSize } = this.settings;
    const widthOf = this.chordWidths();
    const { tr } = this.view.state;
    this.doc.forEach((node, pos, index) => {
      if (index < first || index >= first + count || node.attrs.spacing) return;
      let spacing = 0;
      const row = chordsIn(node).map((c) => ({ at: c.from, box: chords.find((b) => b.id === c.id)! }));
      for (let i = 1; i < row.length; i++) {
        const [a, b] = [row[i - 1], row[i]];
        if (Math.abs(a.box.y - b.box.y) > 1) continue;
        const needed = (widthOf(a.box.symbol) + widthOf(b.box.symbol)) / 2 + fontSize * 0.3;
        spacing = Math.max(spacing, (needed - Math.abs(a.box.x - b.box.x)) / (b.at - a.at) / fontSize);
      }
      if (spacing > 0) tr.setNodeAttribute(pos, 'spacing', Math.min(0.6, Math.ceil(spacing * 20) / 20));
    });
    if (tr.docChanged) this.view.dispatch(tr.setMeta('addToHistory', false));
  }

  removeColumnBreak(line: number) {
    this.view.dispatch(closeHistory(this.view.state.tr).setNodeAttribute(line, 'columnBreak', false));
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
    const section = lineType.create({ kind: 'section', columnBreak: node.attrs.columnBreak, breakColumn: node.attrs.breakColumn }, schema.text(name));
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
    while (size > FONT_MIN && this.arrange({ ...settings, fontSize: size }, true).pages > 1) size -= 0.5;
    const fits = this.arrange({ ...settings, fontSize: size }, true).pages === 1;
    if (fits && size !== settings.fontSize) this.set({ fontSize: size });
    else this.refresh();
    return fits;
  }
}
