/** Reads where the browser really drew each letter. Screen, print and PDF are all built from this. */

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface Cluster {
  text: string;
  /** Offsets into the element's text. */
  from: number;
  to: number;
  /** The letter itself, without the space that letter spacing adds beside it. */
  rect: DOMRect;
}

export function clusters(el: Element): Cluster[] {
  const nodes: { node: Text; start: number }[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = '';
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push({ node, start: text.length });
    text += node.data;
  }
  // The browser adds letter spacing on the right of every letter, in both directions.
  const spacing = el instanceof HTMLElement ? parseFloat(getComputedStyle(el).letterSpacing) || 0 : 0;
  const gap = spacing && spacing * (el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth);
  const range = document.createRange();
  const result: Cluster[] = [];
  let first = 0;
  for (const { segment, index } of segmenter.segment(text)) {
    const end = index + segment.length;
    while (first + 1 < nodes.length && nodes[first + 1].start <= index) first++;
    let last = first;
    while (last + 1 < nodes.length && nodes[last + 1].start < end) last++;
    range.setStart(nodes[first].node, index - nodes[first].start);
    range.setEnd(nodes[last].node, end - nodes[last].start);
    const rects = range.getClientRects();
    const { left, top, width, height } = rects[rects.length - 1] ?? range.getBoundingClientRect();
    result.push({ text: segment, from: index, to: end, rect: new DOMRect(left, top, Math.max(0, width - gap), height) });
  }
  return result;
}

export const isRtlText = (text: string, fallback: boolean) =>
  /[\u0590-\u08FF\uFB1D-\uFDFF]/.test(text) ? true : /[\p{L}\p{N}]/u.test(text) ? false : fallback;
