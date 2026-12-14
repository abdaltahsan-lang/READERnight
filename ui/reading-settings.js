export const FONT_GROUPS = [
  ["Serif", ["Merriweather", "Lora", "Source Serif 4", "Literata", "Crimson Pro", "EB Garamond", "Libre Baskerville", "PT Serif", "Noto Serif", "Bitter", "Spectral", "Cormorant Garamond", "Playfair Display", "Vollkorn"]],
  ["Sans", ["Inter", "Open Sans", "Roboto", "Lato", "Nunito", "Poppins", "Lexend", "Atkinson Hyperlegible", "Work Sans", "DM Sans", "Montserrat", "Noto Sans", "Source Sans 3", "IBM Plex Sans", "Rubik", "Mulish"]],
  ["Monospace", ["Roboto Mono", "Courier Prime", "JetBrains Mono", "Source Code Pro", "IBM Plex Mono"]],
  ["Bangla", ["Noto Sans Bengali", "Noto Serif Bengali", "Hind Siliguri", "Anek Bangla", "Tiro Bangla", "Baloo Da 2", "Mina"]],
];

const FONT_FALLBACKS = {
  serif: "Georgia, 'Times New Roman', serif",
  "sans-serif": "Inter, system-ui, sans-serif",
  monospace: "ui-monospace, Menlo, Consolas, monospace",
};

const serifFonts = new Set(FONT_GROUPS[0][1].concat(FONT_GROUPS[3][1].filter((font) => font === "Noto Serif Bengali" || font === "Tiro Bangla")));
const monoFonts = new Set(FONT_GROUPS[2][1]);

export const FONT_VALUES = [
  "serif",
  "sans-serif",
  "monospace",
  ...FONT_GROUPS.flatMap((group) => group[1]),
];

export function fontCss(font) {
  if (FONT_FALLBACKS[font]) return FONT_FALLBACKS[font];
  const fallback = monoFonts.has(font)
    ? "monospace"
    : serifFonts.has(font)
      ? "serif"
      : "sans-serif";
  return `"${String(font).replace(/["\\\\]/g, "")}", ${fallback}`;
}

export function ensureGoogleFont(font) {
  if (typeof document === "undefined" || !FONT_VALUES.includes(font) || FONT_FALLBACKS[font]) return;
  const id = "nightiex-font-" + font.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  if (document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font).replace(/%20/g, "+") + "&display=swap";
  document.head.appendChild(link);
}

export const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Night" },
  { value: "black", label: "Black" },
  { value: "charcoal", label: "Charcoal" },
  { value: "navy", label: "Navy" },
  { value: "warm", label: "Warm" },
];

export const THEME_PALETTES = {
  light: { panel: "#fffaf0", text: "#20251f", line: "#d7cec0" },
  dark: { panel: "#1b211e", text: "#eceee8", line: "#343f38" },
  black: { panel: "#09090b", text: "#d7d7dc", line: "#29292e" },
  charcoal: { panel: "#18181d", text: "#d8d8dc", line: "#2a2a31" },
  navy: { panel: "#121b2b", text: "#cdd7ea", line: "#2b3b57" },
  warm: { panel: "#211b13", text: "#dccfb6", line: "#403425" },
};
