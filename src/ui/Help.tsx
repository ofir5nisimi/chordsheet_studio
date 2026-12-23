import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { Strings } from './strings';

export function Help({ t, onClose }: { t: Strings; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="help" dir={t.dir} aria-label={t.help} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <header>
        <h2>{t.help}</h2>
        <button className="icon quiet" title={t.close} aria-label={t.close} onClick={onClose}><X /></button>
      </header>
      <dl>
        {t.helpItems.map(([name, text]) => (
          <div key={name}><dt>{name}</dt><dd>{text}</dd></div>
        ))}
      </dl>
      <h3>{t.keys}</h3>
      <table>
        <tbody>
          {t.keyItems.map(([keys, text]) => (
            <tr key={keys}><th scope="row" dir="ltr">{keys.split(' / ').map((k) => <kbd key={k}>{k}</kbd>)}</th><td>{text}</td></tr>
          ))}
        </tbody>
      </table>
    </dialog>
  );
}
