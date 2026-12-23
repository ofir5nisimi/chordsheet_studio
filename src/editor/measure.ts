/** Reads where the browser really drew each letter. Screen, print and PDF are all built from this. */

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface Cluster {
  text: string;
  /** Offsets into the element's text. */
  from: number;
  to: number;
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
    result.push({ text: segment, from: index, to: end, rect: rects[rects.length - 1] ?? range.getBoundingClientRect() });
  }
  return result;
}

export const isRtlText = (text: string, fallback: boolean) =>
  /[\u0590-\u08FF\uFB1D-\uFDFF]/.test(text) ? true : /[\p{L}\p{N}]/u.test(text) ? false : fallback;
