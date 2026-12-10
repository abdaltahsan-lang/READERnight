// Reading and comic settings. Names, ranges, steps and defaults are copied
// exactly from the prototype. Do not change them.

export type Align = "left" | "justify";
export type ThemeKey = "black" | "charcoal" | "navy" | "warm";

export interface Settings {
  font: string;
  fs: number;
  lh: number;
  ls: number;
  ws: number;
  pad: number;
  pg: number;
  al: Align;
  theme: ThemeKey;
  reflow: boolean;
  nums: boolean;
  hyph: boolean;
  foot: boolean;
  wt: number;
  it: boolean;
  ul: boolean;
  sc: boolean;
  up: boolean;
  ind: boolean;
  dim: number;
  wm: number;
  cg: number;
  cb: boolean;
  cd: boolean;
  ct: number;
}

export const DEFAULT_SETTINGS: Settings = {
  font: "Merriweather",
  fs: 19,
  lh: 1.75,
  ls: 0,
  ws: 0,
  pad: 20,
  pg: 0.7,
  al: "left",
  theme: "charcoal",
  reflow: true,
  nums: true,
  hyph: true,
  foot: true,
  wt: 400,
  it: false,
  ul: false,
  sc: false,
  up: false,
  ind: true,
  dim: 0,
  wm: 0,
  cg: 16,
  cb: false,
  cd: true,
  ct: 235,
};

export const THEMES: Record<ThemeKey, [string, string]> = {
  black: ["#000000", "#cfcfd4"],
  charcoal: ["#121214", "#d8d8dc"],
  navy: ["#0c1220", "#cdd7ea"],
  warm: ["#19150f", "#dccfb6"],
};

export type SliderDef = [keyof Settings, string, number, number, number, string];

export const TEXT_SLIDERS: SliderDef[] = [
  ["fs", "Size", 12, 36, 1, "px"],
  ["wt", "Weight", 300, 800, 100, ""],
  ["lh", "Line height", 1.2, 2.4, 0.05, ""],
  ["ls", "Letter space", -0.5, 3, 0.1, "px"],
  ["ws", "Word space", 0, 10, 0.5, "px"],
  ["pad", "Side margin", 8, 48, 1, "px"],
  ["pg", "Paragraph gap", 0, 2, 0.1, "em"],
  ["dim", "Dimmer", 0, 80, 5, "%"],
  ["wm", "Warm filter", 0, 80, 5, "%"],
];

export const COMIC_SLIDERS: SliderDef[] = [
  ["cg", "Page gap", 0, 80, 2, "px"],
  ["ct", "White cut-off", 200, 250, 1, ""],
  ["dim", "Dimmer", 0, 80, 5, "%"],
  ["wm", "Warm filter", 0, 80, 5, "%"],
];

export const SETTINGS_STORAGE_KEY = "nightiex.settings";

function number(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Keeps stored settings inside the prototype's ranges. */
export function mergeSettings(raw: unknown): Settings {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const theme = source.theme;
  return {
    font: typeof source.font === "string" && source.font ? source.font : d.font,
    fs: number(source.fs, 12, 36, d.fs),
    lh: number(source.lh, 1.2, 2.4, d.lh),
    ls: number(source.ls, -0.5, 3, d.ls),
    ws: number(source.ws, 0, 10, d.ws),
    pad: number(source.pad, 8, 48, d.pad),
    pg: number(source.pg, 0, 2, d.pg),
    al: source.al === "justify" ? "justify" : "left",
    theme: theme === "black" || theme === "navy" || theme === "warm" ? theme : "charcoal",
    reflow: bool(source.reflow, d.reflow),
    nums: bool(source.nums, d.nums),
    hyph: bool(source.hyph, d.hyph),
    foot: bool(source.foot, d.foot),
    wt: number(source.wt, 300, 800, d.wt),
    it: bool(source.it, d.it),
    ul: bool(source.ul, d.ul),
    sc: bool(source.sc, d.sc),
    up: bool(source.up, d.up),
    ind: bool(source.ind, d.ind),
    dim: number(source.dim, 0, 80, d.dim),
    wm: number(source.wm, 0, 80, d.wm),
    cg: number(source.cg, 0, 80, d.cg),
    cb: false, // Legacy setting retained for compatibility; speech bubbles stay white.
    cd: bool(source.cd, d.cd),
    ct: number(source.ct, 200, 250, d.ct),
  };
}

export function readLocalSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    return mergeSettings(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}"));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeLocalSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage. The account copy still saves.
  }
}

/** CSS custom properties for the reader and the demo box. */
export function settingsVars(settings: Settings): React.CSSProperties {
  const theme = THEMES[settings.theme] ?? THEMES.charcoal;
  return {
    ["--rbg" as string]: theme[0],
    ["--rtc" as string]: theme[1],
    ["--ff" as string]: fontCss(settings.font),
    ["--fs" as string]: `${settings.fs}px`,
    ["--lh" as string]: settings.lh,
    ["--ls" as string]: `${settings.ls}px`,
    ["--ws" as string]: `${settings.ws}px`,
    ["--pad" as string]: `${settings.pad}px`,
    ["--pg" as string]: `${settings.pg}em`,
    ["--al" as string]: settings.al,
    ["--fw" as string]: settings.wt,
    ["--fst" as string]: settings.it ? "italic" : "normal",
    ["--fvc" as string]: settings.sc ? "small-caps" : "normal",
    ["--tt" as string]: settings.up ? "uppercase" : "none",
    ["--td" as string]: settings.ul ? "underline" : "none",
    ["--dim" as string]: settings.dim,
    ["--wm" as string]: settings.wm,
    ["--cg" as string]: `${settings.cg}px`,
  } as React.CSSProperties;
}

function fontCss(name: string): string {
  // Kept here to avoid importing the client font loader into the server.
  const system: Record<string, string> = {
    "System Sans": "system-ui,-apple-system,sans-serif",
    "System Serif": "Georgia,'Times New Roman',serif",
    "System Mono": "ui-monospace,Menlo,Consolas,monospace",
  };
  if (system[name]) return system[name];
  const groups: Record<string, string> = {
    Serif: "serif",
    Sans: "sans-serif",
    Monospace: "monospace",
    Bangla: "sans-serif",
  };
  const family =
    name === "Merriweather" ||
    [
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
    ].includes(name)
      ? "Serif"
      : [
            "Roboto Mono",
            "Courier Prime",
            "JetBrains Mono",
            "Source Code Pro",
            "IBM Plex Mono",
          ].includes(name)
        ? "Monospace"
        : [
              "Noto Sans Bengali",
              "Noto Serif Bengali",
              "Hind Siliguri",
              "Anek Bangla",
              "Tiro Bangla",
              "Baloo Da 2",
              "Mina",
            ].includes(name)
          ? "Bangla"
          : "Sans";
  return `'${name}',${groups[family]}`;
}
