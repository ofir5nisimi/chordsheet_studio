import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from 'lucide-react';
import { normalizeChord, parseChord, suggestChords } from '../music/chord';
import type { Picker } from '../editor/SheetEditor';
import { isTouch, keepFocus, PHONE, useMedia, visibleArea } from './hooks';
import type { Strings } from './strings';

interface Props {
  picker: Picker;
  used: string[];
  scale: number;
  offset: number;
  t: Strings;
  onPreview: (symbol: string) => void;
  onCommit: (symbol: string) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function ChordPicker({ picker, used, scale, offset, t, onPreview, onCommit, onDelete, onClose }: Props) {
  const [query, setQuery] = useState(picker.initial);
  const [touched, setTouched] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const found = suggestChords(touched ? query : '', used);
    const text = query.trim();
    return touched && text && !parseChord(text) ? [...found, text] : found;
  }, [query, touched, used]);
  const choice = !touched && picker.editing ? picker.initial : (list[active] ?? '');

  useEffect(() => onPreview(touched || !picker.editing ? (query ? choice : '') : picker.initial), [choice, query, touched, picker, onPreview]);

  useLayoutEffect(() => {
    // On a touch screen the keyboard would cover the song. The common chords are one tap away.
    if (isTouch()) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);

  // On a phone the picker is a strip at the bottom. The line it works on moves up to stay visible above it.
  const docked = useMedia(PHONE);
  const { y } = picker.spot;
  useLayoutEffect(() => {
    if (!docked) return;
    const show = () => {
      const el = box.current;
      const view = visualViewport!;
      if (!el) return;
      // Some browsers put the keyboard over the page instead of making the page smaller.
      el.style.bottom = `${Math.max(0, innerHeight - view.height - view.offsetTop)}px`;
      const top = document.querySelector('.sheet')!.getBoundingClientRect().top + y * scale;
      const bar = document.querySelector('.topbar')!.getBoundingClientRect().bottom;
      const below = top + offset + 12 - el.getBoundingClientRect().top;
      if (below > 0) scrollBy(0, below);
      else if (top < bar + 8) scrollBy(0, top - bar - 8);
    };
    show();
    visualViewport!.addEventListener('resize', show);
    return () => visualViewport!.removeEventListener('resize', show);
  }, [docked, y, scale, offset]);

  // Elsewhere keep the whole picker on screen: slide sideways, or open upwards near the bottom.
  useLayoutEffect(() => {
    if (docked) return;
    const el = box.current!;
    const area = visibleArea(el);
    el.style.transform = '';
    const r = el.getBoundingClientRect();
    const dx = r.left < area.left + 8 ? area.left + 8 - r.left : r.right > area.right - 8 ? area.right - 8 - r.right : 0;
    const above = -(r.height + offset + 14);
    const dy = r.bottom <= area.bottom - 8 ? 0 : r.top + above >= area.top + 8 ? above : Math.max(area.top + 8 - r.top, area.bottom - 8 - r.bottom);
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  }, [docked, picker, offset, list.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'Enter') {
      if (picker.editing && touched && !query.trim()) onDelete();
      else onCommit(choice);
    } else if (e.key === 'ArrowDown') setActive((a) => (a + 1) % Math.max(1, list.length));
    else if (e.key === 'ArrowUp') setActive((a) => (a - 1 + list.length) % Math.max(1, list.length));
    else return;
    if (e.key.startsWith('Arrow')) setTouched(true);
    e.preventDefault();
    e.stopPropagation();
  };

  const content = (
    <div
      ref={box}
      className={docked ? 'picker docked' : 'picker'}
      role="dialog"
      aria-label={t.chordName}
      dir={t.dir}
      style={docked ? undefined : { left: picker.spot.x * scale - 130, top: y * scale + offset + 6 }}
      onKeyDown={onKeyDown}
      // Without this a tap on a button first closes the keyboard, the strip moves, and the tap misses.
      onMouseDown={keepFocus}
    >
      <div className="picker-row">
        <input
          ref={input}
          dir="ltr"
          value={query}
          placeholder={t.chordExample}
          aria-label={t.chordName}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setTouched(true);
            setActive(0);
          }}
        />
        <button className="primary" onClick={() => onCommit(choice)}>{picker.editing ? t.change : t.add}</button>
        {docked && picker.editing && <button className="icon quiet danger" title={t.removeChord} aria-label={t.removeChord} onClick={onDelete}><Trash2 /></button>}
        {docked && <button className="icon quiet" title={t.close} aria-label={t.close} onClick={onClose}><X /></button>}
      </div>
      <div className="picker-list" role="listbox" dir="ltr">
        {list.map((symbol, i) => {
          const free = !parseChord(symbol);
          return (
            <button
              key={symbol}
              role="option"
              aria-selected={i === active && (touched || !picker.editing)}
              className={free ? 'free' : ''}
              onPointerEnter={() => onPreview(normalizeChord(symbol))}
              onClick={() => onCommit(symbol)}
            >
              {free ? t.useText(symbol) : symbol}
            </button>
          );
        })}
      </div>
      {picker.editing && !docked && (
        <button className="picker-delete" onClick={onDelete}>{t.removeChord}</button>
      )}
    </div>
  );
  return docked ? createPortal(content, document.body) : content;
}
