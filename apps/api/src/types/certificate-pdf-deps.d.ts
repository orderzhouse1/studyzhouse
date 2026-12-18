/**
 * Ambient modules for CJS packages used by certificate PDF generation.
 */

declare module "arabic-reshaper" {
  const arabicReshaper: {
    convertArabic: (text: string) => string;
    convertArabicBack: (text: string) => string;
  };
  export default arabicReshaper;
}

declare module "bidi-js" {
  type EmbeddingLevels = unknown;
  type BidiApi = {
    getEmbeddingLevels: (text: string) => EmbeddingLevels;
    getReorderedString: (text: string, levels: EmbeddingLevels) => string;
  };
  export default function bidiFactory(): BidiApi;
}
