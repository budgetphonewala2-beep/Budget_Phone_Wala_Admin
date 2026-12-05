/**
 * Code 128 barcodes for the shop's labels (any laser or camera scanner reads them). Digits are packed in pairs
 * (code set C), so a 15-digit IMEI makes a short barcode that fits a small label.
 */
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
export const CODE128_PATTERNS = PATTERNS;
const START_B = 104, START_C = 105, TO_B = 100, TO_C = 99, STOP = 106;

/** Symbol values for the text, including start and check symbols but not the stop symbol. */
export function code128Values(text: string): number[] {
  if (!/^[\x20-\x7e]*$/.test(text) || text.length === 0) throw new Error("Code 128 labels take printable ASCII text");
  const values: number[] = [];
  let i = 0;
  const digitRun = (from: number) => { let n = 0; while (from + n < text.length && /\d/.test(text[from + n])) n++; return n; };
  // start in C when the text begins with at least 4 digits (or is all digits)
  let set: "B" | "C" = digitRun(0) >= 4 || (digitRun(0) === text.length && text.length % 2 === 0) ? "C" : "B";
  values.push(set === "C" ? START_C : START_B);
  while (i < text.length) {
    const run = digitRun(i);
    if (set === "C") {
      if (run >= 2) { values.push(Number(text.slice(i, i + 2))); i += 2; continue; }
      values.push(TO_B); set = "B";
    } else if (run >= 4 && (run % 2 === 0 || i + run === text.length || run >= 6)) {
      if (run % 2 === 1) { values.push(text.charCodeAt(i) - 32); i++; }
      values.push(TO_C); set = "C";
      continue;
    }
    if (set === "B") { values.push(text.charCodeAt(i) - 32); i++; }
  }
  const check = values.reduce((sum, v, k) => sum + (k === 0 ? v : v * k), 0) % 103;
  values.push(check);
  return values;
}

/** Bar/space widths in modules, starting with a bar, ending with the stop pattern. */
export function code128Widths(text: string): number[] {
  return [...code128Values(text), STOP].flatMap((v) => PATTERNS[v].split("").map(Number));
}

/** An SVG barcode (black bars on white, 10-module quiet zones). Height and module width in SVG units. */
export function code128Svg(text: string, opts: { module?: number; height?: number } = {}): string {
  const m = opts.module ?? 2, h = opts.height ?? 60, quiet = 10 * m;
  let x = quiet, bar = true, rects = "";
  for (const w of code128Widths(text)) {
    if (bar) rects += `<rect x="${x}" y="0" width="${w * m}" height="${h}"/>`;
    x += w * m;
    bar = !bar;
  }
  const width = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" preserveAspectRatio="none" shape-rendering="crispEdges"><rect width="${width}" height="${h}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}
