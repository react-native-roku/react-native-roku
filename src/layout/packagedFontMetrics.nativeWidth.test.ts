import { expect, it } from "vitest";
import { measurePackagedFace, type PackagedFontFace } from "./packagedFontMetrics";

// Regular Inter's missing-glyph advance from the pinned Label corpus.
const inter: PackagedFontFace = {
  units: 2048,
  ascent: 1984,
  descent: -494,
  gap: 0,
  missing: 1344,
  ascii: String.fromCharCode(1024).repeat(128),
  ranges: [],
};

it.each([
  { size: 16, text: "按向下键选择频道", layout: 80, native: 88 },
  { size: 17, text: "请点击右上角设置按钮，配置您的服务器地址", layout: 220, native: 220 },
  { size: 21, text: "直播", layout: 26, native: 28 },
  { size: 38, text: "请点击右上角设置按钮，配置您的服务器地址", layout: 480, native: 500 },
  { size: 38.4, text: "请点击右上角设置按钮，配置您的服务器地址", layout: 500, native: 500 },
])("preserves the native fallback width of $text at $size px", ({ size, text, layout, native }) => {
  const metrics = measurePackagedFace(inter, size);
  expect(metrics.width(text)).toBe(layout);
  expect(metrics.labelWidth?.(text)).toBe(native);
  expect(metrics.labelWidth?.(text, true)).toBe(native);
});

it("fits the native Label after rounding each kerned advance", () => {
  const text = "Performant";
  const designAdvances = [1308, 1194, 771, 758, 1228, 771, 1794, 1150, 1210, 670];
  const ascii = [...inter.ascii];
  for (let i = 0; i < text.length; i++)
    ascii[text.charCodeAt(i)] = String.fromCharCode(designAdvances[i]);
  const classes = (glyphs: string) =>
    Array.from({ length: 95 }, (_, i) =>
      String.fromCharCode(33 + glyphs.indexOf(String.fromCharCode(i + 32))),
    ).join("");
  const face = {
    ...inter,
    ascii: ascii.join(""),
    pairAdvances: {
      left: classes("Prf"),
      right: classes("efmo"),
      rows: ["", "!!", '\"\"\"', "$#"],
      adjustments: [0, -11, 32, -60],
    },
  };
  const metrics = measurePackagedFace(face, 18);
  expect(metrics.width(text)).toBe(89);
  expect(metrics.labelWidth?.(text)).toBe(91);
  expect(metrics.labelWidth?.(text, true)).toBe(91);
});
