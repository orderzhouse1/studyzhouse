/**
 * Bidi-aware text layout for pdfkit documents in Arabic.
 *
 * fontkit shapes and orders Arabic itself when the `rtla` feature is requested, so text must be
 * passed in logical order (pre-reordering with bidi-js reverses it a second time). The Arabic font
 * (Noto Naskh Arabic) has no Latin glyphs, so Latin/digit runs are drawn in Helvetica and runs are
 * placed right-to-left manually, each Latin run kept left-to-right internally.
 *
 * The document must register the Arabic font under the name "ar".
 */

export const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_MARKS_RE = /[\u064B-\u0652\u0670]/g;

export type RtlAlign = "right" | "center" | "left";
/** Arabic-Indic numbers are drawn as their own runs: inside a longer Arabic run fontkit reverses them. */
const ARABIC_NUMBER_RE = /^[\u0660-\u0669\u06F0-\u06F9٫٬.,/:-]+$/;
const TRAILING_PUNCT_RE = /^(.*?[^.:,;!?،؛؟])([.:,;!?،؛؟]+)$/;
type Run = { text: string; ar: boolean; w: number; solo?: boolean };
type TextOpts = PDFKit.Mixins.TextOptions;

export class RtlText {
  constructor(readonly doc: PDFKit.PDFDocument) {}

  protected measure(text: string, ar: boolean, size: number): number {
    this.doc.font(ar ? "ar" : "Helvetica").fontSize(size);
    return this.doc.widthOfString(text, ar ? ({ features: ["rtla"] } as TextOpts) : {});
  }

  protected lines(s: string, width: number, size: number): Run[][] {
    // In an RTL paragraph a Latin word's trailing punctuation belongs on its left, as its own run.
    const words = (s || "")
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((w) => {
        const m = !ARABIC_RE.test(w) ? TRAILING_PUNCT_RE.exec(w) : null;
        return m ? [m[1], "\u0000" + m[2]] : [w];
      });
    const space = this.measure(" ", false, size);
    const out: Run[][] = [];
    let line: Run[] = [];
    let lineW = 0;
    for (let word of words) {
      let solo = word.startsWith("\u0000");
      if (solo) word = word.slice(1);
      const ar = ARABIC_RE.test(word);
      if (ar && ARABIC_NUMBER_RE.test(word)) solo = true;
      let ww: number;
      try {
        ww = this.measure(word, ar, size);
      } catch {
        // fontkit can fail positioning some diacritic combinations; drop the marks for that word.
        word = word.replace(ARABIC_MARKS_RE, "");
        ww = this.measure(word, ar, size);
      }
      if (line.length && lineW + space + ww > width) {
        out.push(line);
        line = [];
        lineW = 0;
      }
      if (ww > width) ww = width; // over-long token: clipped visually rather than overflowing
      const last = line[line.length - 1];
      if (last && last.ar === ar && !solo && !last.solo) {
        last.text += " " + word;
        last.w = this.measure(last.text, ar, size);
      } else line.push({ text: word, ar, w: ww, solo });
      lineW = line.reduce((a, r) => a + r.w, 0) + space * (line.length - 1);
    }
    if (line.length) out.push(line);
    return out.length ? out : [[]];
  }

  lineHeight(size: number) {
    return size * 1.55;
  }

  height(s: string, width: number, size: number) {
    return this.lines(s, width, size).length * this.lineHeight(size);
  }

  /** Draws `s` (logical order) inside [x, x+width]; returns the height used. */
  draw(
    s: string,
    x: number,
    y: number,
    width: number,
    size: number,
    color: string,
    align: RtlAlign = "right",
    link?: string,
  ): number {
    const ls = this.lines(s, width, size);
    const space = this.measure(" ", false, size);
    ls.forEach((runs, i) => {
      const lw = runs.reduce((a, r) => a + r.w, 0) + space * Math.max(0, runs.length - 1);
      let right = align === "right" ? x + width : align === "center" ? x + (width + lw) / 2 : x + lw;
      const ly = y + i * this.lineHeight(size);
      runs.forEach((r, j) => {
        if (j > 0 && r.solo && !r.ar) right += space; // punctuation hugs the preceding Latin word
        const left = right - r.w;
        this.doc.font(r.ar ? "ar" : "Helvetica").fontSize(size).fillColor(color);
        // fontkit lays Arabic-Indic digits out right-to-left; pre-reverse so the number reads correctly.
        const txt = r.ar && r.solo && ARABIC_NUMBER_RE.test(r.text) ? [...r.text].reverse().join("") : r.text;
        this.doc.text(txt, left, ly + (r.ar ? 0 : size * 0.18), {
          lineBreak: false,
          width: r.w + 1,
          ...(r.ar ? { features: ["rtla"] } : {}),
          ...(link && !r.ar ? { link } : {}),
        } as TextOpts);
        right = left - space;
      });
    });
    return ls.length * this.lineHeight(size);
  }
}
