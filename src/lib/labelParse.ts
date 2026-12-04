/**
 * Reads the short text printed on the shop's phone labels, for example "S24 8/128 BL" or "IP 13 PM 256 GD",
 * and turns it into brand, model, RAM, storage and colour. Used only for a model the system has not seen before;
 * after one phone of a model is saved, scanning its IMEI fills everything in.
 */
export type ParsedLabel = { brand?: string; model?: string; ramGb?: number; storageGb?: number; color?: string };

const COLOURS: Record<string, string> = {
  BL: "Blue", BLU: "Blue", BLUE: "Blue", BK: "Black", BLK: "Black", BLACK: "Black", WH: "White", WHT: "White", WHITE: "White",
  GR: "Green", GRN: "Green", GREEN: "Green", GY: "Grey", GRY: "Grey", GREY: "Grey", GRAY: "Grey", SL: "Silver", SLV: "Silver",
  SILVER: "Silver", GD: "Gold", GLD: "Gold", GOLD: "Gold", PR: "Purple", PUR: "Purple", PRP: "Purple", PURPLE: "Purple",
  RD: "Red", RED: "Red", YL: "Yellow", YLW: "Yellow", YELLOW: "Yellow", PK: "Pink", PNK: "Pink", PINK: "Pink",
  VL: "Violet", VIO: "Violet", VIOLET: "Violet", CR: "Cream", CRM: "Cream", CREAM: "Cream", MINT: "Mint", OR: "Orange",
  ORG: "Orange", ORANGE: "Orange", NT: "Natural Titanium", NAT: "Natural Titanium", NATURAL: "Natural Titanium",
  TB: "Titanium Black", TBK: "Titanium Black", TG: "Titanium Grey", TV: "Titanium Violet", TBL: "Titanium Blue",
  MID: "Midnight", MIDNIGHT: "Midnight", STAR: "Starlight", STARLIGHT: "Starlight", GRAPHITE: "Graphite", LAV: "Lavender",
  LAVENDER: "Lavender", NAVY: "Navy", BEIGE: "Beige", BRONZE: "Bronze", COPPER: "Copper", TEAL: "Teal", SKY: "Sky Blue",
};

// brand words the shop may type, and how the brand is written in the app
const BRANDS: [RegExp, string][] = [
  [/^(APPLE|IPHONE|IP|I)$/, "Apple"], [/^(SAMSUNG|SAM|SAMS|GALAXY|SS)$/, "Samsung"], [/^(XIAOMI|MI|REDMI|POCO)$/, "Xiaomi"],
  [/^VIVO$/, "Vivo"], [/^OPPO$/, "Oppo"], [/^REALME$/, "Realme"], [/^(ONEPLUS|OP|1\+)$/, "OnePlus"], [/^(GOOGLE|PIXEL)$/, "Google"],
  [/^NOTHING$/, "Nothing"], [/^(MOTOROLA|MOTO)$/, "Motorola"], [/^IQOO$/, "iQOO"], [/^HONOR$/, "Honor"], [/^NOKIA$/, "Nokia"],
  [/^TECNO$/, "Tecno"], [/^INFINIX$/, "Infinix"], [/^LAVA$/, "Lava"],
];
// words that stay in the model name for these brands
const KEEP_AS_MODEL = new Set(["REDMI", "POCO", "PIXEL", "GALAXY", "MOTO"]);

const SUFFIX: Record<string, string> = { PM: "Pro Max", PRO: "Pro", MAX: "Max", PLUS: "Plus", ULTRA: "Ultra", FE: "FE", MINI: "mini", LITE: "Lite", NOTE: "Note", EDGE: "Edge", NEO: "Neo" };

const titleWord = (w: string) => (SUFFIX[w] ?? (/^[A-Z]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w));

export function parseLabel(text: string): ParsedLabel {
  const out: ParsedLabel = {};
  let s = ` ${text.toUpperCase().replace(/[,|]/g, " ").replace(/\s+/g, " ").trim()} `;

  // RAM/storage like 8/128, 8+128, 8GB/256GB, 12/1TB
  const pair = s.match(/\s(\d{1,2})\s*(?:GB)?\s*[/+]\s*(\d{1,4})\s*(GB|TB|T)?(?=\s)/);
  if (pair) {
    out.ramGb = Number(pair[1]);
    out.storageGb = pair[3] === "TB" || pair[3] === "T" ? Number(pair[2]) * 1024 : Number(pair[2]);
    s = s.replace(pair[0], " ");
  } else {
    const one = [...s.matchAll(/\s(\d{2,4})\s*(GB|TB|T)?(?=\s)/g)].find((m) => m[2] || [32, 64, 128, 256, 512, 1024].includes(Number(m[1])));
    if (one) {
      out.storageGb = one[2] === "TB" || one[2] === "T" ? Number(one[1]) * 1024 : Number(one[1]);
      s = s.replace(one[0], " ");
    } else {
      const tb = s.match(/\s(\d)\s*(TB|T)(?=\s)/);
      if (tb) { out.storageGb = Number(tb[1]) * 1024; s = s.replace(tb[0], " "); }
    }
  }

  let words = s.trim().split(" ").filter(Boolean);
  // colour: the last word(s) that are a known colour
  for (let n = Math.min(2, words.length); n >= 1; n--) {
    const tail = words.slice(-n).join(" ");
    const key = tail.replace(/\s/g, "");
    if (COLOURS[key] || COLOURS[tail]) { out.color = COLOURS[key] ?? COLOURS[tail]; words = words.slice(0, -n); break; }
  }

  // brand: an explicit brand word, else guess from the model shape
  const bi = words.findIndex((w) => BRANDS.some(([re]) => re.test(w)));
  if (bi >= 0) {
    out.brand = BRANDS.find(([re]) => re.test(words[bi]))![1];
    const w = words[bi];
    if (out.brand === "Apple" && (w === "IP" || w === "I" || w === "IPHONE")) words.splice(bi, 1, "IPHONE");
    else if (!KEEP_AS_MODEL.has(w)) words.splice(bi, 1);
  }
  const first = words[0] ?? "";
  if (!out.brand) {
    if (/^I?\d{1,2}(PM|PRO|MAX|PLUS|MINI)?$/.test(first) && Number(first.replace(/\D/g, "")) >= 6 && Number(first.replace(/\D/g, "")) <= 20) {
      out.brand = "Apple";
      words[0] = first.replace(/^I/, "");
      words.unshift("IPHONE");
    } else if (/^(S|A|M|F|Z)\d{1,2}[A-Z]*$/.test(first) || /^(FOLD|FLIP)\d*$/.test(first)) {
      out.brand = "Samsung";
    } else if (/^(Y|V|T|X)\d{1,3}[A-Z]*$/.test(first)) {
      out.brand = "Vivo";
    }
  }
  // split fused suffixes: 13PM -> 13 PM, S24FE -> S24 FE
  words = words.flatMap((w) => {
    const m = w.match(/^([A-Z]?\d{1,3})(PM|PRO|MAX|PLUS|ULTRA|FE|MINI|LITE)$/);
    return m ? [m[1], m[2]] : [w];
  });
  if (out.brand === "Samsung" && words[0] && words[0] !== "GALAXY" && /^(S|A|M|F|Z|NOTE|FOLD|FLIP)/.test(words[0])) words.unshift("GALAXY");

  const model = words.map((w) => (w === "IPHONE" ? "iPhone" : titleWord(w))).join(" ").trim();
  if (model) out.model = model;
  return out;
}
