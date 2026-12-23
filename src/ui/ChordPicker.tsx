import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { normalizeChord, parseChord, suggestChords } from '../music/chord';
import type { Picker } from '../editor/SheetEditor';
import { isTouch } from './hooks';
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

  // Keep the whole picker on screen: slide sideways, or open upwards near the bottom.
  useLayoutEffect(() => {
    const el = box.current!;
    const area = el.closest('.stage')!.getBoundingClientRect();
    el.style.transform = '';
    const r = el.getBoundingClientRect();
    const dx = r.left < area.left + 8 ? area.left + 8 - r.left : r.right > area.right - 8 ? area.right - 8 - r.right : 0;
    const dy = r.bottom > area.bottom - 8 ? -(r.height + offset + 14) : 0;
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  }, [picker, offset, list.length]);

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

  return (
    <div
      ref={box}
      className="picker"
      role="dialog"
      aria-label={t.chordName}
      dir={t.dir}
      style={{ left: picker.spot.x * scale - 130, top: picker.spot.y * scale + offset + 6 }}
      onKeyDown={onKeyDown}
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
        <button className="primary" onClick={() => onCommit(choice)}>{t.add}</button>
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
      {picker.editing && (
        <button className="picker-delete" onClick={onDelete}>{t.removeChord}</button>
      )}
    </div>
  );
}
