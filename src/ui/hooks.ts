import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { Transaction } from 'prosemirror-state';
import type { SheetEditor } from '../editor/SheetEditor';
import { SPACING_MAX } from '../song/schema';

export const useEditor = (editor: SheetEditor) => useSyncExternalStore(editor.subscribe, editor.getSnapshot);

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

/** Letters on the play screen, in screen pixels. */
export const PLAY_SIZES = { min: 14, max: 48 };

export const PHONE = '(max-width: 759px)';

export const isTouch = () => matchMedia('(pointer: coarse)').matches;

/** The part of the stage that can be seen: a phone scrolls the whole document, other screens only the stage. */
export function visibleArea(el: Element) {
  const stage = el.closest('.stage')!.getBoundingClientRect();
  const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
  return { left: Math.max(0, stage.left), right: Math.min(innerWidth, stage.right), top: Math.max(bar, stage.top), bottom: Math.min(innerHeight, stage.bottom) };
}

/** Some browsers put the keyboard over the page instead of making the page smaller: this lifts a strip above it. */
export function aboveKeyboard(el: HTMLElement, gap = 0) {
  const view = visualViewport!;
  el.style.bottom = `${Math.max(0, innerHeight - view.height - view.offsetTop) + gap}px`;
}

/** Keeps the text cursor where it is when a button is pressed. */
export const keepFocus = (e: React.MouseEvent) => (e.target as Element).closest('button') && e.preventDefault();

export const SPACING_STEP = 0.05;

/** Changes the letter spacing of lines. All steps until `done` are one undo. */
export function useSpacing(editor: SheetEditor, lines: number[], value: number) {
  const first = useRef<Transaction | undefined>(undefined);
  const current = useRef(value);
  const target = useRef(lines);
  useEffect(() => {
    current.current = value;
    target.current = lines;
  }, [value, lines]);
  const set = useCallback(
    (next: number) => {
      const spacing = Math.min(SPACING_MAX, Math.max(0, Math.round(next / SPACING_STEP) * SPACING_STEP));
      if (Math.abs(spacing - current.current) < SPACING_STEP / 2) return;
      current.current = spacing;
      const tr = editor.setSpacing(target.current, spacing, first.current);
      first.current ??= tr;
    },
    [editor],
  );
  const step = useCallback((by: 1 | -1) => set(current.current + by * SPACING_STEP), [set]);
  const done = useCallback(() => {
    first.current = undefined;
  }, []);
  return { set, step, done };
}
