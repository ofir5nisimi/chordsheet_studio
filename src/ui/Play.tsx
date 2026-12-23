import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Pause, Play as PlayIcon, Plus, X } from 'lucide-react';
import type { SheetEditor } from '../editor/SheetEditor';
import { SPEED_MAX } from '../song/schema';
import { PLAY_SIZES, useEditor } from './hooks';
import type { Strings } from './strings';

/** The controls go away while the song rolls, so that they do not cover it. */
const HIDE_AFTER = 2500;

interface Props {
  editor: SheetEditor;
  t: Strings;
  /** Letters, in screen pixels. */
  size: number;
  scroller: () => Element;
  onSize: (size: number) => void;
  onClose: () => void;
}

/** Asks the device to keep its screen on. Browsers allow it only on secure pages, and give it up when the page is hidden. */
function useScreenOn() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (over) void lock.release();
      } catch {
        // Not allowed now, for example with a nearly empty battery. The song still rolls.
      }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, []);
}

/** The song alone on the screen, rolling by itself. A tap anywhere starts and stops it. */
export function Play({ editor, t, size, scroller, onSize, onClose }: Props) {
  const { settings } = useEditor(editor);
  const { speed } = settings;
  const [rolling, setRolling] = useState(false);
  const [shown, setShown] = useState(true);
  const [stir, setStir] = useState(0);
  const held = useRef(false);
  useScreenOn();

  // One step of speed is a tenth of a letter's height each second.
  const pace = speed * size * 0.1;
  useEffect(() => {
    if (!rolling) return;
    const el = scroller();
    let position = el.scrollTop;
    let shownAt = position;
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      // Scrolled by hand or by a pedal: go on from there.
      if (held.current || Math.abs(el.scrollTop - shownAt) > 1.5) position = el.scrollTop;
      else position += (pace * Math.min(100, now - last)) / 1000;
      last = now;
      const end = el.scrollHeight - el.clientHeight;
      if (!held.current) el.scrollTop = position;
      shownAt = el.scrollTop;
      if (position >= end) {
        setRolling(false);
        return setShown(true);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [rolling, pace, scroller]);

  useEffect(() => {
    if (!rolling) return;
    const timer = setTimeout(() => setShown(false), HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [rolling, stir]);

  const show = useCallback(() => {
    setShown(true);
    setStir((n) => n + 1);
  }, []);
  const toggle = useCallback(() => {
    show();
    setRolling((r) => !r);
  }, [show]);
  const setSpeed = useCallback((by: number) => {
    show();
    editor.setSpeed(Math.min(SPEED_MAX, Math.max(1, editor.getSnapshot().settings.speed + by)));
  }, [editor, show]);

  useEffect(() => {
    const stage = document.querySelector<HTMLElement>('.stage')!;
    // Keys and pedals scroll what has the focus.
    stage.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === ' ') toggle();
      else if (e.key === '+' || e.key === '=') setSpeed(1);
      else if (e.key === '-') setSpeed(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onMove = (e: PointerEvent) => e.pointerType === 'mouse' && (e.movementX || e.movementY) && show();
    const hold = () => void (held.current = true);
    const letGo = () => void (held.current = false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointermove', onMove);
    stage.addEventListener('click', toggle);
    stage.addEventListener('touchstart', hold, { passive: true });
    window.addEventListener('touchend', letGo);
    window.addEventListener('touchcancel', letGo);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointermove', onMove);
      stage.removeEventListener('click', toggle);
      stage.removeEventListener('touchstart', hold);
      window.removeEventListener('touchend', letGo);
      window.removeEventListener('touchcancel', letGo);
    };
  }, [onClose, setSpeed, show, toggle]);

  return (
    <div className="player" role="toolbar" aria-label={t.play} data-hidden={!shown}>
      <button className="icon primary" title={rolling ? t.pause : t.roll} aria-label={rolling ? t.pause : t.roll} onClick={toggle}>{rolling ? <Pause /> : <PlayIcon />}</button>
      <div className="control" role="group" aria-label={t.speed}>
        <span>{t.speed}</span>
        <div className="stepper">
          <button className="icon" title={t.slower} aria-label={t.slower} disabled={speed <= 1} onClick={() => setSpeed(-1)}><Minus /></button>
          <span className="value">{speed}</span>
          <button className="icon" title={t.faster} aria-label={t.faster} disabled={speed >= SPEED_MAX} onClick={() => setSpeed(1)}><Plus /></button>
        </div>
      </div>
      <div className="control" role="group" aria-label={t.letters}>
        <span>{t.letters}</span>
        <div className="stepper">
          <button className="icon" title={t.smaller} aria-label={t.smaller} disabled={size <= PLAY_SIZES.min} onClick={() => { show(); onSize(size - 2); }}><Minus /></button>
          <button className="icon" title={t.bigger} aria-label={t.bigger} disabled={size >= PLAY_SIZES.max} onClick={() => { show(); onSize(size + 2); }}><Plus /></button>
        </div>
      </div>
      <button className="icon quiet" title={t.stopPlaying} aria-label={t.stopPlaying} onClick={onClose}><X /></button>
    </div>
  );
}
