"use client";

// Same font groups and the same on-demand Google Fonts strategy as the prototype.

export const FONT_GROUPS: Array<[string, string, string[]]> = [
  [
    "Serif",
    "serif",
    [
      "Merriweather",
      "Lora",
      "Source Serif 4",
      "Literata",
      "Crimson Pro",
      "EB Garamond",
      "Libre Baskerville",
      "PT Serif",
      "Noto Serif",
      "Bitter",
      "Spectral",
      "Cormorant Garamond",
      "Playfair Display",
      "Vollkorn",
    ],
  ],
  [
    "Sans",
    "sans-serif",
    [
      "Inter",
      "Open Sans",
      "Roboto",
      "Lato",
      "Nunito",
      "Poppins",
      "Lexend",
      "Atkinson Hyperlegible",
      "Work Sans",
      "DM Sans",
      "Montserrat",
      "Noto Sans",
      "Source Sans 3",
      "IBM Plex Sans",
      "Rubik",
      "Mulish",
    ],
  ],
  [
    "Monospace",
    "monospace",
    ["Roboto Mono", "Courier Prime", "JetBrains Mono", "Source Code Pro", "IBM Plex Mono"],
  ],
  [
    "Bangla",
    "sans-serif",
    ["Noto Sans Bengali", "Noto Serif Bengali", "Hind Siliguri", "Anek Bangla", "Tiro Bangla", "Baloo Da 2", "Mina"],
  ],
  ["System", "", ["System Sans", "System Serif", "System Mono"]],
];

const SYSTEM_FONTS: Record<string, string> = {
  "System Sans": "system-ui,-apple-system,sans-serif",
  "System Serif": "Georgia,'Times New Roman',serif",
  "System Mono": "ui-monospace,Menlo,Consolas,monospace",
};

const SPECS = [
  "ital,wght@0,300..700;1,300..700",
  "ital,wght@0,400..700;1,400..700",
  "ital,wght@0,400;0,700;1,400;1,700",
  "wght@300..700",
  "wght@400..700",
  "wght@400;700",
  "",
];

const loaded = new Set<string>();

export function fontInfo(name: string): { n?: string; css: string } {
  if (SYSTEM_FONTS[name]) return { css: SYSTEM_FONTS[name] };
  for (const [, group, names] of FONT_GROUPS) {
    if (names.includes(name)) return { n: name, css: `'${name}',${group}` };
  }
  return { n: "Merriweather", css: "'Merriweather',serif" };
}

/** Loads one font family, trying progressively simpler weight specs. */
export function loadFont(name: string, onReady?: () => void): void {
  const info = fontInfo(name);
  const family = info.n;
  if (!family || loaded.has(family) || typeof document === "undefined") return;
  loaded.add(family);

  let index = 0;
  const next = () => {
    if (index >= SPECS.length) return;
    const spec = SPECS[index];
    index += 1;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=" +
      family.replace(/ /g, "+") +
      (spec ? ":" + spec : "") +
      "&display=swap";
    link.onload = () => {
      document.fonts
        .load("1em '" + family + "'")
        .then(() => onReady?.())
        .catch(() => undefined);
    };
    link.onerror = () => {
      link.remove();
      next();
    };
    document.head.appendChild(link);
  };
  next();
}
