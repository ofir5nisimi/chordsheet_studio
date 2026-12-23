import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Strings } from './strings';

/** Makes a new song from text that was copied somewhere else. */
export function PasteSong({ t, onSong, onClose }: { t: Strings; onSong: (text: string, html: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="help paste-song" dir={t.dir} aria-label={t.pasteSong} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <header>
        <h2>{t.pasteSong}</h2>
        <button className="icon quiet" title={t.close} aria-label={t.close} onClick={onClose}><X /></button>
      </header>
      <p>{t.pasteHint}</p>
      <textarea
        autoFocus
        dir="auto"
        value={text}
        placeholder={t.pasteHere}
        aria-label={t.pasteHere}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text/plain');
          if (text.trim() || !pasted.trim()) return;
          e.preventDefault();
          onSong(pasted, e.clipboardData.getData('text/html'));
        }}
      />
      <button className="primary wide" disabled={!text.trim()} onClick={() => onSong(text, '')}>{t.makeSong}</button>
    </dialog>
  );
}
