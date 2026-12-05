import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";
import {
  ACCENT_PRESETS,
  FONT_PRESETS,
  HIGHLIGHT_PRESETS,
  backgroundUrl,
  baseColours,
  clampDim,
  clampFontSize,
  clearThemeOverrides,
  contrastInk,
  luminance,
  normaliseTheme,
  normalizeHex,
  parseThemesFile,
  rgba,
  resolveColours,
  resolveTheme,
  themeTemplate,
  themeVars,
  usesCustomBackground,
  withThemeApplied,
  type ThemeDefinition,
} from "./themes";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const minimal: ThemeDefinition = {
  id: "test-theme",
  name: "Test Theme",
  base: "dark",
  accent: "#7C5CFF",
  highlight: "#22D3EE",
};

describe("themes.json shipped with the app", () => {
  const file = () => JSON.parse(read("public/themes/themes.json"));
  const parsed = () => {
    const r = parseThemesFile(file());
    if (!r.ok) throw new Error(r.error);
    return r.file;
  };

  it("is valid JSON that parses", () => {
    const f = parsed();
    expect(f.version).toBe(1);
    expect(f.themes.length).toBeGreaterThanOrEqual(8);
  });

  it("contains built-in Dark and Light presets", () => {
    const ids = parsed().themes.map((t) => t.id);
    expect(ids).toContain("dark");
    expect(ids).toContain("light");
    expect(parsed().themes.find((t) => t.id === "dark")?.base).toBe("dark");
    expect(parsed().themes.find((t) => t.id === "light")?.base).toBe("light");
  });

  it("has unique ids and non-empty names", () => {
    const themes = parsed().themes;
    expect(new Set(themes.map((t) => t.id)).size).toBe(themes.length);
    for (const t of themes) expect(t.name.trim().length).toBeGreaterThan(0);
  });

  it("uses valid colours throughout", () => {
    for (const t of parsed().themes) {
      expect(t.accent).toMatch(/^#[0-9A-F]{6}$/);
      expect(t.highlight).toMatch(/^#[0-9A-F]{6}$/);
      for (const v of Object.values(t.colours ?? {})) expect(v).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("every referenced background image exists in the backgrounds folder", () => {
    for (const t of parsed().themes) {
      const img = t.background?.image;
      if (!img) continue;
      expect(fs.existsSync(path.join(root, "public/themes/backgrounds", img)), `missing ${img}`).toBe(true);
    }
  });

  it("the backgrounds folder ships a README so users know what to add", () => {
    const readme = read("public/themes/backgrounds/README.md");
    expect(readme.toLowerCase()).toContain("background");
    expect(readme).toContain("themes.json");
  });

  it("every theme declares a background mode", () => {
    for (const t of parsed().themes) {
      expect(["none", "solid", "image"]).toContain(t.background?.mode);
    }
  });
});

describe("theme validation", () => {
  it("accepts a minimal valid theme", () => {
    const r = normaliseTheme(minimal);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme.id).toBe("test-theme");
      expect(r.theme.highlight).toBe("#22D3EE");
      expect(r.theme.builtin).toBe(false);
    }
  });

  it("requires id, name, base and accent", () => {
    expect(normaliseTheme({ ...minimal, id: "" }).ok).toBe(false);
    expect(normaliseTheme({ ...minimal, name: "  " }).ok).toBe(false);
    expect(normaliseTheme({ ...minimal, base: "blue" as never }).ok).toBe(false);
    expect(normaliseTheme({ ...minimal, accent: "orange" }).ok).toBe(false);
    expect(normaliseTheme(null).ok).toBe(false);
  });

  it("rejects unsafe ids", () => {
    expect(normaliseTheme({ ...minimal, id: "../evil" }).ok).toBe(false);
    expect(normaliseTheme({ ...minimal, id: "has space" }).ok).toBe(false);
  });

  it("rejects invalid colour overrides", () => {
    expect(normaliseTheme({ ...minimal, colours: { main: "black" } }).ok).toBe(false);
    expect(normaliseTheme({ ...minimal, background: { mode: "solid", colour: "nope" } }).ok).toBe(false);
  });

  it("rejects unknown background modes", () => {
    expect(normaliseTheme({ ...minimal, background: { mode: "video" } }).ok).toBe(false);
  });

  it("normalises hex to upper case and clamps sizing", () => {
    const r = normaliseTheme({
      ...minimal,
      accent: "#abcdef",
      colours: { main: "#010203" },
      fonts: { size: 99 },
      background: { mode: "image", image: "x.jpg", dim: 500 },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme.accent).toBe("#ABCDEF");
      expect(r.theme.colours?.main).toBe("#010203");
      expect(r.theme.fonts?.size).toBe(18);
      expect(r.theme.background?.dim).toBe(100);
    }
  });

  it("accepts a bare array as a themes file", () => {
    const r = parseThemesFile([minimal]);
    expect(r.ok).toBe(true);
  });

  it("rejects duplicate ids in one file", () => {
    expect(parseThemesFile({ themes: [minimal, minimal] }).ok).toBe(false);
  });

  it("rejects a file without themes", () => {
    expect(parseThemesFile({ version: 1 }).ok).toBe(false);
    expect(parseThemesFile("nope").ok).toBe(false);
  });
});

describe("resolving a theme", () => {
  it("merges palette over the base", () => {
    const dark = baseColours("dark");
    const light = baseColours("light");
    expect(dark.main).toBe("#050505");
    expect(light.main).toBe("#FAFAF7");
    const colours = resolveColours({
      ...minimal,
      colours: { main: "#123456" },
    });
    expect(colours.main).toBe("#123456");
    expect(colours.sidebar).toBe(dark.sidebar);
  });

  it("applies overrides on top of the theme", () => {
    const applied = resolveTheme({ ...minimal }, { accent: "#14B8A6", highlight: "#FFD166", font: "Georgia" });
    expect(applied.accent).toBe("#14B8A6");
    expect(applied.highlight).toBe("#FFD166");
    expect(applied.fonts.sans).toBe("Georgia");
  });

  it("ignores invalid overrides", () => {
    const applied = resolveTheme({ ...minimal }, { accent: "not-a-colour", highlight: "#zzzzzz" });
    expect(applied.accent).toBe(minimal.accent);
    expect(applied.highlight).toBe(minimal.highlight);
  });

  it("defaults fonts when the theme has none", () => {
    const applied = resolveTheme({ ...minimal });
    expect(applied.fonts.sans).toBe(FONT_PRESETS[0].value);
    expect(applied.fonts.size).toBe(14);
  });

  it("resolves background overrides and clamping", () => {
    const applied = resolveTheme(
      { ...minimal, background: { mode: "image", image: "a.jpg", dim: 30 } },
      { backgroundDim: 90 },
    );
    expect(applied.background.mode).toBe("image");
    expect(applied.background.image).toBe("a.jpg");
    expect(applied.background.dim).toBe(90);
  });

  it("emits every surface variable", () => {
    const vars = themeVars(resolveTheme({ ...minimal }));
    for (const key of [
      "--bg-main",
      "--bg-sidebar",
      "--bg-panel",
      "--bg-elevated",
      "--border",
      "--grid-line",
      "--text-primary",
      "--text-secondary",
      "--text-muted",
      "--accent-orange",
      "--accent",
      "--focus",
      "--accent-ink",
      "--highlight",
      "--font",
      "--font-heading",
      "--font-size",
    ]) {
      expect(vars[key], key).toBeTruthy();
    }
  });

  it("sets a readable ink for the accent", () => {
    const vars = themeVars(resolveTheme({ ...minimal, accent: "#A3E635" }));
    expect(vars["--accent-ink"]).toBe("#0B0B0B");
    expect(contrastInk("#050505")).toBe("#FFFFFF");
  });

  it("builds wallpaper variables for image backgrounds", () => {
    const vars = themeVars(resolveTheme({ ...minimal, background: { mode: "image", image: "bg.jpg", dim: 60 } }));
    expect(vars["--app-bg-image"]).toBe('url("bg.jpg")');
    expect(vars["--app-bg-dim"]).toBe("rgba(0, 0, 0, 0.6)");
    expect(vars["--bg-sidebar-a"]).toContain("rgba(");
  });

  it("keeps opaque surfaces for the none mode", () => {
    const vars = themeVars(resolveTheme({ ...minimal, background: { mode: "none" } }));
    expect(vars["--app-bg-image"]).toBe("none");
    expect(vars["--app-bg-dim"]).toBe("transparent");
  });

  it("reports translucent chrome correctly", () => {
    expect(usesCustomBackground("none")).toBe(false);
    expect(usesCustomBackground("solid")).toBe(true);
    expect(usesCustomBackground("image")).toBe(true);
  });
});

describe("background paths", () => {
  it("resolves relative paths against the themes folder", () => {
    expect(backgroundUrl("aurora.svg")).toBe("/themes/backgrounds/aurora.svg");
    expect(backgroundUrl("/aurora.svg")).toBe("/themes/backgrounds/aurora.svg");
    expect(backgroundUrl("aurora.svg", "themes/backgrounds")).toBe("themes/backgrounds/aurora.svg");
  });

  it("leaves data URLs and absolute URLs alone", () => {
    expect(backgroundUrl("data:image/png;base64,AA")).toBe("data:image/png;base64,AA");
    expect(backgroundUrl("https://x/y.jpg")).toBe("https://x/y.jpg");
  });

  it("returns null when there is no image", () => {
    expect(backgroundUrl(undefined)).toBeNull();
  });
});

describe("theme template", () => {
  it("is valid JSON that round-trips through the parser", () => {
    const parsed = parseThemesFile(JSON.parse(themeTemplate()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.file.themes[0].id).toBe("my-theme");
      expect(parsed.file.themes[0].background?.mode).toBe("image");
    }
  });

  it("documents every supported field", () => {
    const obj = JSON.parse(themeTemplate()).themes[0];
    for (const key of ["id", "name", "base", "accent", "highlight", "colours", "fonts", "background"]) {
      expect(obj[key], key).toBeDefined();
    }
  });
});

describe("preset lists", () => {
  it("has enough accent and highlight choices", () => {
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(HIGHLIGHT_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const hex of [...ACCENT_PRESETS, ...HIGHLIGHT_PRESETS]) expect(hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it("offers font stacks", () => {
    expect(FONT_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const f of FONT_PRESETS) expect(f.value.length).toBeGreaterThan(3);
  });
});

describe("applying a preset clears overrides", () => {
  const loaded = {
    themeId: "midnight",
    accent: "#A3E635",
    highlight: "#FFD166",
    font: "Georgia, serif",
    backgroundMode: "image" as const,
    backgroundColour: "#123456",
    backgroundImage: "data:image/jpeg;base64,AAAA",
    backgroundDim: 80,
  };

  it("drops accent, highlight, font, wallpaper and tint", () => {
    const next = withThemeApplied(loaded, "forest");
    expect(next.themeId).toBe("forest");
    expect(next.accent).toBe("");
    expect(next.highlight).toBe("");
    expect(next.font).toBe("");
    expect(next.backgroundMode).toBe("theme");
    expect(next.backgroundImage).toBeNull();
  });

  it("clears the custom tint so the preset keeps its own colour", () => {
    expect(withThemeApplied(loaded, "forest").backgroundColour).toBe("");
  });

  it("resolves to the preset's own accent afterwards", () => {
    const court = parseThemesFile(JSON.parse(read("public/themes/themes.json")));
    if (!court.ok) throw new Error(court.error);
    const forest = court.file.themes.find((t) => t.id === "forest")!;
    const applied = resolveTheme(forest, withThemeApplied(loaded, "forest"));
    expect(applied.accent).toBe(forest.accent);
    expect(applied.background.mode).toBe(forest.background?.mode);
    expect(applied.background.colour).toBe(forest.background?.colour);
  });

  it("clearThemeOverrides keeps the selected theme", () => {
    const next = clearThemeOverrides(loaded);
    expect(next.themeId).toBe("midnight");
    expect(next.accent).toBe("");
    expect(next.backgroundMode).toBe("theme");
  });
});

describe("background paths resolve to a real URL", () => {
  it("preset images become absolute paths, not stylesheet-relative ones", () => {
    // A bare "aurora.jpg" in a CSS custom property resolves under /assets/
    // (the stylesheet's folder), which 404s. The loader must emit a rooted path.
    const res = parseThemesFile(JSON.parse(read("public/themes/themes.json")));
    if (!res.ok) throw new Error(res.error);
    const aurora = res.file.themes.find((t) => t.id === "aurora")!;
    const folder = `/themes/${(res.file.backgroundsPath ?? "backgrounds").replace(/^\/+/, "")}`;
    expect(backgroundUrl(aurora.background?.image, folder)).toBe("/themes/backgrounds/aurora.jpg");
  });

  it("the app loader uses a leading slash", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("const folder = `/themes/");
  });

  it("imported themes get rooted paths too", () => {
    const view = read("src/components/ThemesView.tsx");
    expect(view).toContain('backgroundUrl(image, "/themes/backgrounds")');
  });
});

describe("accent contrast in the stylesheet", () => {
  const css = () => read("src/styles.css");

  it("accent-filled controls use the computed ink colour", () => {
    const sheet = css();
    expect(sheet).toContain("var(--accent-ink, #fff)");
    // Primary button, segmented control and day tabs must all follow it.
    const hits = sheet.match(/var\(--accent-ink, #fff\)/g) ?? [];
    expect(hits.length).toBeGreaterThanOrEqual(5);
  });

  it("no accent background still hard-codes white text", () => {
    const sheet = css();
    const offenders = sheet.split("\n").filter((line) =>
      /background:\s*var\(--accent-orange\)/.test(line) && /color:\s*#fff/.test(line),
    );
    expect(offenders).toEqual([]);
  });
});
describe("a null image override must not erase the theme wallpaper", () => {
  const themed: ThemeDefinition = {
    id: "wall",
    name: "Wall",
    base: "dark",
    accent: "#2E90FA",
    highlight: "#22D3EE",
    background: { mode: "image", image: "/themes/backgrounds/aurora.jpg", dim: 50 },
  };

  it("keeps the theme image when the override is null", () => {
    const applied = resolveTheme(themed, { backgroundImage: null });
    expect(applied.background.image).toBe("/themes/backgrounds/aurora.jpg");
    expect(themeVars(applied)["--app-bg-image"]).toContain("aurora.jpg");
  });

  it("uses a user-picked data URL when provided", () => {
    const applied = resolveTheme(themed, { backgroundImage: "data:image/jpeg;base64,AAAA" });
    expect(applied.background.image).toBe("data:image/jpeg;base64,AAAA");
  });

  it("applying the preset keeps its wallpaper after clearing overrides", () => {
    const cleared = withThemeApplied(
      { themeId: "dark", accent: "", highlight: "", font: "", backgroundMode: "theme", backgroundColour: "", backgroundImage: null, backgroundDim: 45 },
      "wall",
    );
    const applied = resolveTheme(themed, cleared);
    expect(applied.background.mode).toBe("image");
    expect(applied.background.image).toBe("/themes/backgrounds/aurora.jpg");
  });
});

describe("colour maths", () => {
  it("computes WCAG luminance at the extremes and at mid grey", () => {
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(luminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(luminance("#808080")).toBeCloseTo(0.2159, 3);
    expect(luminance("#808080")).toBeLessThan(luminance("#A0A0A0"));
  });

  it("normalises hex with or without a hash", () => {
    expect(normalizeHex("#ff940e")).toBe("#FF940E");
    expect(normalizeHex("ff940e")).toBe("#FF940E");
    expect(normalizeHex("  #7c5cff  ")).toBe("#7C5CFF");
  });

  it("rejects malformed colours", () => {
    expect(normalizeHex("#fff")).toBeNull();
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("#gggggg")).toBeNull();
    expect(normalizeHex("")).toBeNull();
  });

  it("builds rgba strings and clamps alpha", () => {
    expect(rgba("#FF940E", 0.5)).toBe("rgba(255, 148, 14, 0.5)");
    expect(rgba("#FF940E", 2)).toBe("rgba(255, 148, 14, 1)");
    expect(rgba("#FF940E", -1)).toBe("rgba(255, 148, 14, 0)");
    expect(rgba("nope", 0.5)).toBe("rgba(0, 0, 0, 0.5)");
  });

  it("clamps font sizes into the readable range", () => {
    expect(clampFontSize(99)).toBe(18);
    expect(clampFontSize(3)).toBe(13);
    expect(clampFontSize(14.6)).toBe(15);
    expect(clampFontSize("x")).toBe(14);
    expect(clampFontSize(NaN)).toBe(14);
  });

  it("clamps dim values and rounds them", () => {
    expect(clampDim(-20)).toBe(0);
    expect(clampDim(500)).toBe(100);
    expect(clampDim(44.6)).toBe(45);
    expect(clampDim("x")).toBe(45);
  });
});

describe("theme validation edge cases", () => {
  it("falls back to the accent when highlight is missing", () => {
    const noHighlight = { id: minimal.id, name: minimal.name, base: minimal.base, accent: "#abcdef" };
    const r = normaliseTheme(noHighlight);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.highlight).toBe("#ABCDEF");
  });

  it("trims id and name", () => {
    const r = normaliseTheme({ ...minimal, id: "  spaced-id ", name: "  Test Theme  " });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme.id).toBe("spaced-id");
      expect(r.theme.name).toBe("Test Theme");
    }
  });

  it("drops unknown fields instead of carrying them through", () => {
    const r = normaliseTheme({ ...minimal, script: "<img onerror=alert(1)>" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.keys(r.theme)).not.toContain("script");
      expect(Object.keys(r.theme)).toEqual(
        expect.arrayContaining(["id", "name", "base", "accent", "highlight", "builtin"]),
      );
    }
  });

  it("only honours builtin when it is literally true", () => {
    const yes = normaliseTheme({ ...minimal, builtin: true });
    const no = normaliseTheme({ ...minimal, builtin: "yes" });
    expect(yes.ok && yes.theme.builtin).toBe(true);
    expect(no.ok && no.theme.builtin).toBe(false);
  });

  it("names the offending colour in the error", () => {
    const r = normaliseTheme({ ...minimal, colours: { main: "black" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/colour "main"/);
  });

  it("ignores colour keys that are not part of the palette", () => {
    const r = normaliseTheme({ ...minimal, colours: { glow: "#123456" } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.colours).toBeUndefined();
  });

  it("treats a background without a mode as no background", () => {
    const r = normaliseTheme({ ...minimal, background: { colour: "#000000", dim: 50 } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.background).toBeUndefined();
  });

  it("treats an empty image path as no image", () => {
    const r = normaliseTheme({ ...minimal, background: { mode: "image", image: "" } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.background?.image).toBeUndefined();
  });

  it("ignores blank font entries", () => {
    const r = normaliseTheme({ ...minimal, fonts: { sans: "   ", heading: "" } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.fonts).toBeUndefined();
  });
});

describe("themes file parsing details", () => {
  it("always reports version 1 and keeps backgroundsPath", () => {
    const r = parseThemesFile({ version: 5, backgroundsPath: "pics/wallpapers", themes: [minimal] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.version).toBe(1);
      expect(r.file.backgroundsPath).toBe("pics/wallpapers");
    }
  });

  it("rejects an empty themes array", () => {
    const r = parseThemesFile({ themes: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/no themes/i);
  });

  it("rejects a themes field that is not an array", () => {
    expect(parseThemesFile({ themes: "nope" }).ok).toBe(false);
    expect(parseThemesFile({ themes: 42 }).ok).toBe(false);
  });

  it("rejects non-object theme entries", () => {
    expect(parseThemesFile([minimal, null]).ok).toBe(false);
    expect(parseThemesFile([minimal, "theme"]).ok).toBe(false);
  });
});

describe("override precedence", () => {
  const wall: ThemeDefinition = {
    id: "wall",
    name: "Wall",
    base: "light",
    accent: "#2E90FA",
    highlight: "#22D3EE",
    background: { mode: "image", image: "/themes/backgrounds/aurora.jpg", colour: "#101010", dim: 40 },
  };

  it("uses the light base when the theme asks for it", () => {
    expect(resolveTheme(wall).colours.main).toBe("#FAFAF7");
  });

  it("lets an explicit background mode win over the theme", () => {
    expect(resolveTheme(wall, { backgroundMode: "solid", backgroundColour: "#123456" }).background.mode).toBe("solid");
    expect(resolveTheme(wall, { backgroundMode: "none" }).background.mode).toBe("none");
  });

  it("treats backgroundMode \"theme\" as the theme's own mode", () => {
    const applied = resolveTheme(wall, { backgroundMode: "theme" });
    expect(applied.background.mode).toBe("image");
    expect(applied.background.image).toBe("/themes/backgrounds/aurora.jpg");
  });

  it("ignores an invalid override colour and keeps the theme colour", () => {
    const applied = resolveTheme(wall, { backgroundColour: "red" });
    expect(applied.background.colour).toBe("#101010");
  });

  it("upper-cases a valid override colour", () => {
    expect(resolveTheme(wall, { backgroundColour: "#0b1220" }).background.colour).toBe("#0B1220");
  });

  it("keeps a theme heading font even when the body font is overridden", () => {
    const heading = resolveTheme({ ...minimal, fonts: { heading: "Cinzel" } }, { font: "Georgia" });
    expect(heading.fonts.heading).toBe("Cinzel");
    expect(heading.fonts.sans).toBe("Georgia");
  });

  it("reuses the body override for headings when the theme has none", () => {
    expect(resolveTheme(minimal, { font: "Georgia" }).fonts.heading).toBe("Georgia");
  });

  it("clamps the dim override", () => {
    expect(resolveTheme(wall, { backgroundDim: 500 }).background.dim).toBe(100);
    expect(resolveTheme(wall, { backgroundDim: -5 }).background.dim).toBe(0);
  });

  it("does not mutate the theme it resolves", () => {
    const before = JSON.stringify(wall);
    resolveTheme(wall, { accent: "#14B8A6" });
    expect(JSON.stringify(wall)).toBe(before);
  });
});

describe("solid background variables", () => {
  it("tints every surface with the solid colour", () => {
    const vars = themeVars(resolveTheme({ ...minimal, background: { mode: "solid", colour: "#0b1220" } }));
    expect(vars["--app-bg"]).toBe("#0B1220");
    expect(vars["--app-bg-image"]).toBe("none");
    expect(vars["--app-bg-dim"]).toBe("transparent");
    expect(vars["--bg-main-a"]).toBe("rgba(5, 5, 5, 0.55)");
    expect(vars["--bg-sidebar-a"]).toBe("rgba(24, 24, 24, 0.75)");
    expect(vars["--bg-panel-a"]).toBe("rgba(32, 32, 32, 0.8)");
  });

  it("keeps the toolbar alias in step with the panel", () => {
    const vars = themeVars(resolveTheme(minimal));
    expect(vars["--bg-toolbar"]).toBe(vars["--bg-panel"]);
  });

  it("emits the font size with a px unit", () => {
    expect(themeVars(resolveTheme({ ...minimal, fonts: { size: 16 } }))["--font-size"]).toBe("16px");
  });

  it("keeps opaque chrome when an image mode has no image", () => {
    const vars = themeVars(resolveTheme({ ...minimal, background: { mode: "image", image: "" } }));
    expect(vars["--app-bg-image"]).toBe("none");
    expect(vars["--bg-sidebar-a"]).toBe("#181818");
  });
});

describe("image dim boundaries", () => {
  const withDim = (dim: number) =>
    themeVars(resolveTheme({ ...minimal, background: { mode: "image", image: "bg.jpg", dim } }));

  it("renders a fully transparent veil at 0", () => {
    expect(withDim(0)["--app-bg-dim"]).toBe("rgba(0, 0, 0, 0)");
  });

  it("renders a fully opaque veil at 100", () => {
    expect(withDim(100)["--app-bg-dim"]).toBe("rgba(0, 0, 0, 1)");
  });

  it("translates surfaces at a fixed alpha over a wallpaper", () => {
    const vars = withDim(60);
    expect(vars["--bg-sidebar-a"]).toBe("rgba(24, 24, 24, 0.82)");
    expect(vars["--bg-main-a"]).toBe("rgba(5, 5, 5, 0.35)");
    expect(vars["--bg-panel-a"]).toBe("rgba(32, 32, 32, 0.72)");
  });
});

describe("applying presets keeps unrelated settings", () => {
  const loaded = {
    themeId: "midnight",
    accent: "#A3E635",
    highlight: "#FFD166",
    font: "Georgia, serif",
    backgroundMode: "image" as const,
    backgroundColour: "#123456",
    backgroundImage: "data:image/jpeg;base64,AAAA",
    backgroundDim: 80,
  };

  it("keeps the wallpaper dim, which is not a preset override", () => {
    expect(withThemeApplied(loaded, "forest").backgroundDim).toBe(80);
  });

  it("does not mutate the appearance it was given", () => {
    const before = JSON.stringify(loaded);
    withThemeApplied(loaded, "forest");
    expect(JSON.stringify(loaded)).toBe(before);
  });

  it("clearThemeOverrides is the same as re-applying the current theme", () => {
    expect(clearThemeOverrides(loaded)).toEqual(withThemeApplied(loaded, loaded.themeId));
  });

  it("resolves to the preset's own fonts after clearing overrides", () => {
    const preset: ThemeDefinition = { ...minimal, fonts: { sans: "Georgia", size: 16 } };
    const applied = resolveTheme(preset, withThemeApplied(loaded, "test-theme"));
    expect(applied.fonts.sans).toBe("Georgia");
    expect(applied.fonts.size).toBe(16);
  });
});

describe("theme template details", () => {
  it("declares the backgrounds folder and a working example theme", () => {
    const obj = JSON.parse(themeTemplate());
    expect(obj.version).toBe(1);
    expect(obj.backgroundsPath).toBe("backgrounds");
    expect(obj.themes).toHaveLength(1);
    expect(obj.themes[0].background.mode).toBe("image");
    expect(obj.themes[0].background.image).toBe("my-background.jpg");
  });

  it("uses only valid colours and a clampable font size", () => {
    const theme = JSON.parse(themeTemplate()).themes[0];
    expect(clampFontSize(theme.fonts.size)).toBe(theme.fonts.size);
    for (const hex of [theme.accent, theme.highlight, ...Object.values(theme.colours)]) {
      expect(normalizeHex(hex as string), String(hex)).not.toBeNull();
    }
  });
});