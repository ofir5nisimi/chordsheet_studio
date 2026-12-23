import fontkit from '@pdf-lib/fontkit';
import bidiFactory from 'bidi-js';
import {
  beginText, degrees, endText, PDFDocument, PDFHexString, rgb, setFillingRgbColor, setFontAndSize, setTextMatrix, showText,
  type PDFFont, type PDFPage,
} from 'pdf-lib';
import boldUrl from '../assets/fonts/Heebo-Bold.ttf?url';
import signsUrl from '../assets/fonts/MusicSigns.ttf?url';
import regularUrl from '../assets/fonts/Heebo-Regular.ttf?url';
import { PAGE_H, PAGE_W } from '../editor/flow';
import type { PageSnapshot, TextRun } from './snapshot';

const PT = 72 / 96;
const FEATURES = { liga: false, clig: false, kern: false };

interface Glyph {
  codePoints: number[];
}
interface FontProgram {
  unitsPerEm: number;
  hasGlyphForCodePoint(code: number): boolean;
  layout(text: string, features: object): { glyphs: Glyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] };
}
interface Face {
  font: PDFFont;
  program: FontProgram;
  name: string;
}

const bidi = bidiFactory();

function parseColor(css: string) {
  const [r, g, b] = (css.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number);
  return [r / 255, g / 255, b / 255] as const;
}

/** Letters the fonts do not have, such as emoji, are drawn as a small picture. */
async function drawPicture(pdf: PDFDocument, page: PDFPage, run: TextRun, letter: TextRun['letters'][number]) {
  const zoom = 4;
  const canvas = document.createElement('canvas');
  const width = letter.right - letter.left;
  canvas.width = Math.ceil((width + 2) * zoom);
  canvas.height = Math.ceil(run.height * zoom);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(zoom, zoom);
  ctx.font = `${run.bold ? 700 : 400} ${run.size}px "Sheet", sans-serif`;
  ctx.fillStyle = run.color;
  ctx.fillText(letter.text, 0, run.ascent);
  const image = await pdf.embedPng(canvas.toDataURL('image/png'));
  page.drawImage(image, {
    x: letter.left * PT,
    y: (PAGE_H - run.top - canvas.height / zoom) * PT,
    width: (canvas.width / zoom) * PT,
    height: (canvas.height / zoom) * PT,
    rotate: degrees(0),
  });
}

/** Draws the pages with real, selectable text. Every letter goes exactly where the screen had it. */
export async function buildPdf(pages: PageSnapshot[], info: { title: string; artist: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(info.title, { showInWindowTitleBar: true });
  if (info.artist) pdf.setAuthor(info.artist);
  pdf.setCreator('ChordSheet Studio');

  const load = async (url: string, subset: boolean): Promise<Omit<Face, 'name'>> => {
    const bytes = await (await fetch(url)).arrayBuffer();
    const font = await pdf.embedFont(bytes, { subset, features: FEATURES });
    return { font, program: (font as unknown as { embedder: { font: FontProgram } }).embedder.font };
  };
  const [regular, bold, signs] = await Promise.all([load(regularUrl, true), load(boldUrl, true), load(signsUrl, false)]);

  for (const { runs, rules } of pages) {
    const page = pdf.addPage([PAGE_W * PT, PAGE_H * PT]);
    const names = new Map<object, string>();
    const faceOn = (face: Omit<Face, 'name'>): Face => {
      let name = names.get(face);
      if (!name) names.set(face, (name = page.node.newFontDictionary('F', face.font.ref).toString().slice(1)));
      return { ...face, name };
    };
    for (const r of rules) {
      page.drawRectangle({ x: r.left * PT, y: (PAGE_H - r.top - r.height) * PT, width: r.width * PT, height: r.height * PT, color: rgb(...parseColor(r.color)) });
    }
    for (const run of runs) {
      const { levels } = bidi.getEmbeddingLevels(run.text, run.dir);
      const [r, g, b] = parseColor(run.color);
      const baseline = (PAGE_H - run.top - run.ascent) * PT;
      let offset = 0;
      const letters = run.letters.map((l) => {
        const level = levels[offset];
        offset += l.text.length;
        return { ...l, shown: level & 1 ? (bidi.getMirroredCharacter(l.text) ?? l.text) : l.text };
      });
      // PDF readers expect letters from left to right, also for Hebrew.
      letters.sort((a, z) => a.left - z.left);
      for (const letter of letters) {
        const codes = [...letter.shown].map((c) => c.codePointAt(0)!);
        const face = [run.bold ? bold : regular, signs].find((f) => codes.every((c) => f.program.hasGlyphForCodePoint(c)));
        if (!face) {
          if (letter.text.trim()) await drawPicture(pdf, page, run, letter);
          continue;
        }
        const { font, program, name } = faceOn(face);
        const size = run.size * PT;
        const { positions } = program.layout(letter.shown, FEATURES);
        const hex = font.encodeText(letter.shown).asString();
        const unit = size / program.unitsPerEm;
        let x = letter.left * PT;
        const operators = [beginText(), setFillingRgbColor(r, g, b), setFontAndSize(name, size)];
        positions.forEach((p, i) => {
          operators.push(
            setTextMatrix(1, 0, 0, 1, x + p.xOffset * unit, baseline + p.yOffset * unit),
            showText(PDFHexString.of(hex.slice(i * 4, i * 4 + 4))),
          );
          x += p.xAdvance * unit;
        });
        page.pushOperators(...operators, endText());
      }
    }
  }
  return pdf.save();
}
