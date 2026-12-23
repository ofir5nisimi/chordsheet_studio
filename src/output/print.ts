import { snapshotPages } from './snapshot';

/** Builds a hidden print copy, one element per sheet of paper, whenever the browser is about to print. */
export function enablePrinting(getSheet: () => { sheet: HTMLElement; scale: number } | null): () => void {
  let copy: HTMLElement | null = null;
  const before = () => {
    copy?.remove();
    const source = getSheet();
    if (!source) return;
    copy = document.createElement('div');
    copy.className = 'print-copy';
    for (const page of snapshotPages(source.sheet, source.scale)) {
      const paper = document.createElement('div');
      paper.className = 'print-page';
      for (const r of page.rules) {
        const el = document.createElement('i');
        el.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:${r.color}`;
        paper.append(el);
      }
      for (const r of page.runs) {
        const el = document.createElement('span');
        el.textContent = r.text;
        el.dir = r.dir;
        el.style.cssText = `left:${r.left}px;top:${r.top}px;line-height:${r.height}px;font-size:${r.size}px;font-weight:${r.bold ? 700 : 400};color:${r.color};letter-spacing:${r.spacing}px`;
        paper.append(el);
      }
      copy.append(paper);
    }
    document.body.append(copy);
  };
  const after = () => {
    copy?.remove();
    copy = null;
  };
  window.addEventListener('beforeprint', before);
  window.addEventListener('afterprint', after);
  return () => {
    after();
    window.removeEventListener('beforeprint', before);
    window.removeEventListener('afterprint', after);
  };
}
