/**
 * The twelve presets (docs/plan.md D83): a ground, a text colour and seven hues for each of
 * light and dark. `theme.ts` derives every other value from these and from
 * `packages/core/tokens.ts`, and moves a hue toward the text colour until it reads at the
 * preset's contrast (4.5:1, 7:1 for `contrast`).
 *
 * The palettes follow the public colour schemes of the same names (Solarized, Nord,
 * Dracula, gruvbox, Catppuccin, Tokyo Night, One): `credits`, which each sheet opens with.
 */

/** Red, orange, yellow, green, cyan, blue, purple. */
export type Hues = [string, string, string, string, string, string, string];

export interface Scheme {
  bg: string;
  fg: string;
  hues: Hues;
  /**
   * The text colour and hues are final: written as given, not moved toward the text colour.
   * For a hand-tuned scheme (a test holds it to the preset's contrast); the comment beside
   * it says what changed from the canonical palette.
   */
  exact?: boolean;
}

export interface Preset {
  name: string;
  doc: string;
  /**
   * The colour schemes that the palette follows, each with its copyright line as its authors write it and
   * its licence. Absent for a palette of our own.
   */
  credits?: readonly string[];
  /** The contrast text colours reach on the editor's ground. */
  target: number;
  radius: string;
  /** The code font; the default look's when absent. */
  fontMono?: string;
  /** Absent for `native`: the built-in look, whose colours follow the page. */
  light?: Scheme;
  dark?: Scheme;
}

export const PRESETS: Preset[] = [
  {
    name: "native",
    doc: "The default look: the page's own text colour and font.",
    target: 4.5,
    radius: "8px",
  },
  {
    name: "paper",
    doc: "Warm paper and ink, square corners.",
    target: 4.5,
    radius: "2px",
    light: {
      bg: "#f7f2e8",
      fg: "#2a2724",
      hues: ["#a23b2f", "#a35a12", "#8a6a00", "#3d7a3a", "#1f7a7a", "#2f5f93", "#7a4b8c"],
    },
    dark: {
      bg: "#1d1b18",
      fg: "#e9e3d6",
      hues: ["#e29a8c", "#e5a870", "#d9bd6a", "#a3c98a", "#84c9c4", "#8fb5e0", "#c6a3d6"],
    },
  },
  {
    name: "ink",
    doc: "Near-white and near-black with saturated hues.",
    target: 4.5,
    radius: "6px",
    light: {
      bg: "#ffffff",
      fg: "#0a0a0b",
      hues: ["#b3261e", "#a8480a", "#7c5a00", "#1e7a34", "#05707a", "#1a56b8", "#6b3fb0"],
    },
    dark: {
      bg: "#0b0c0f",
      fg: "#ececf0",
      hues: ["#ff8a80", "#ffa766", "#e8c25a", "#7fd493", "#5fd0dc", "#7aa8ff", "#b79cff"],
    },
  },
  {
    name: "contrast",
    doc: "Black on white and white on black; text reaches 7:1 (WCAG AAA).",
    target: 7,
    radius: "0",
    light: {
      bg: "#ffffff",
      fg: "#000000",
      hues: ["#8c0000", "#7a3300", "#5c4400", "#00560f", "#005259", "#003f99", "#5a1f99"],
    },
    dark: {
      bg: "#000000",
      fg: "#ffffff",
      hues: ["#ff9d94", "#ffb36b", "#ffe066", "#8dff9f", "#7df3ff", "#a5c8ff", "#e0b3ff"],
    },
  },
  {
    name: "mono",
    doc: "Greys only.",
    target: 4.5,
    radius: "4px",
    light: {
      bg: "#fafafa",
      fg: "#1a1a1a",
      hues: ["#404040", "#4d4d4d", "#595959", "#333333", "#666666", "#262626", "#595959"],
    },
    dark: {
      bg: "#151515",
      fg: "#e8e8e8",
      hues: ["#bdbdbd", "#c9c9c9", "#d4d4d4", "#a8a8a8", "#9a9a9a", "#e0e0e0", "#b0b0b0"],
    },
  },
  {
    name: "solarized",
    doc: "Solarized light and dark.",
    credits: ["Solarized: Copyright (c) 2011 Ethan Schoonover, MIT"],
    target: 4.5,
    radius: "4px",
    // Hand-tuned from Ethan Schoonover's palette. Solarized's accents sit near 3:1 by design.
    // Where one is below 4.5:1 on a ground of the editor (`editorGrounds`), only its OKLCH
    // lightness moved: hue and chroma are kept.
    light: {
      // base3 as is. Text is base01 a little darker (#586e75 reads 4.2:1 on a marked
      // line). Accents darkened: red #dc322f, orange #cb4b16, yellow #b58900, green #859900,
      // cyan #2aa198, blue #268bd2, violet #6c71c4.
      bg: "#fdf6e3",
      fg: "#53686f",
      hues: ["#c8161c", "#b73800", "#875d00", "#5c6c00", "#007169", "#0068ad", "#5b5cae"],
      exact: true,
    },
    dark: {
      // base03 and base1 as is. The same accents lightened.
      bg: "#002b36",
      fg: "#93a1a1",
      hues: ["#ff6e61", "#f97547", "#c2961e", "#90a61f", "#39ada3", "#42a3eb", "#8e95ec"],
      exact: true,
    },
  },
  {
    name: "nord",
    doc: "Nord's snow storm and polar night.",
    credits: [
      "Nord: Copyright (c) 2016-present Sven Greb <development@svengreb.de> (https://www.svengreb.de), MIT",
    ],
    target: 4.5,
    radius: "6px",
    // Hand-tuned from nordtheme.com's sixteen colours. Ground and text are canonical (nord6
    // and nord0 light, nord0 and nord4 dark). An accent that misses 4.5:1 on a ground of
    // the editor (`editorGrounds`) keeps its hue and chroma and moves in OKLCH lightness only, by
    // the least that reaches it; the others are canonical.
    light: {
      // nord11, nord12, nord13, nord14, nord7, nord10, nord15, all darkened.
      bg: "#eceff4",
      fg: "#2e3440",
      hues: ["#9e444f", "#914f3a", "#795c1a", "#50683a", "#3d6867", "#41638c", "#795673"],
      exact: true,
    },
    dark: {
      // nord13, nord14 and nord8 as is; nord11, nord12, nord10 and nord15 lightened.
      bg: "#2e3440",
      fg: "#d8dee9",
      hues: ["#fc979e", "#eda189", "#ebcb8b", "#a3be8c", "#88c0d0", "#96b7d7", "#cfa8c8"],
      exact: true,
    },
  },
  {
    name: "dracula",
    doc: "Dracula, with Alucard as its light scheme.",
    credits: ["Dracula: Copyright (c) 2023 Dracula Theme, MIT"],
    target: 4.5,
    radius: "6px",
    light: {
      bg: "#fffbeb",
      fg: "#1f1f1f",
      hues: ["#cb3a2a", "#a34d14", "#846e15", "#14710a", "#036a96", "#3b5bdb", "#644ac9"],
    },
    dark: {
      bg: "#282a36",
      fg: "#f8f8f2",
      hues: ["#ff5555", "#ffb86c", "#f1fa8c", "#50fa7b", "#8be9fd", "#8aa8ff", "#bd93f9"],
    },
  },
  {
    name: "gruvbox",
    doc: "gruvbox light and dark.",
    credits: ["gruvbox: Pavel Pertsev (https://github.com/morhetz/gruvbox), MIT"],
    target: 4.5,
    radius: "4px",
    light: {
      bg: "#fbf1c7",
      fg: "#3c3836",
      hues: ["#9d0006", "#af3a03", "#b57614", "#79740e", "#427b58", "#076678", "#8f3f71"],
    },
    dark: {
      bg: "#282828",
      fg: "#ebdbb2",
      hues: ["#fb4934", "#fe8019", "#fabd2f", "#b8bb26", "#8ec07c", "#83a598", "#d3869b"],
    },
  },
  {
    name: "catppuccin",
    doc: "Catppuccin Latte and Mocha.",
    credits: ["Catppuccin: Copyright (c) 2021 Catppuccin, MIT"],
    target: 4.5,
    radius: "8px",
    light: {
      bg: "#eff1f5",
      fg: "#4c4f69",
      hues: ["#d20f39", "#fe640b", "#df8e1d", "#40a02b", "#179299", "#1e66f5", "#8839ef"],
    },
    dark: {
      bg: "#1e1e2e",
      fg: "#cdd6f4",
      hues: ["#f38ba8", "#fab387", "#f9e2af", "#a6e3a1", "#94e2d5", "#89b4fa", "#cba6f7"],
    },
  },
  {
    name: "tokyo-night",
    doc: "Tokyo Night Day and Night.",
    credits: [
      "Tokyo Night: Copyright (c) 2018-present Enkia, MIT",
      "tokyonight.nvim (Day): Folke Lemaitre (https://github.com/folke/tokyonight.nvim), Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0)",
    ],
    target: 4.5,
    radius: "6px",
    light: {
      bg: "#e1e2e7",
      fg: "#343b58",
      hues: ["#f52a65", "#b15c00", "#8c6c3e", "#587539", "#007197", "#2e7de9", "#9854f1"],
    },
    dark: {
      bg: "#1a1b26",
      fg: "#c0caf5",
      hues: ["#f7768e", "#ff9e64", "#e0af68", "#9ece6a", "#7dcfff", "#7aa2f7", "#bb9af7"],
    },
  },
  {
    name: "one",
    doc: "Atom's One Light and One Dark.",
    credits: ["One Light and One Dark: Copyright (c) 2016 GitHub Inc., MIT"],
    target: 4.5,
    radius: "4px",
    light: {
      bg: "#fafafa",
      fg: "#383a42",
      hues: ["#e45649", "#986801", "#c18401", "#50a14f", "#0184bc", "#4078f2", "#a626a4"],
    },
    dark: {
      bg: "#282c34",
      fg: "#abb2bf",
      hues: ["#e06c75", "#d19a66", "#e5c07b", "#98c379", "#56b6c2", "#61afef", "#c678dd"],
    },
  },
];
