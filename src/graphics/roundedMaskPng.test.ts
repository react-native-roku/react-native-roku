import { inflateSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { TextRasterCache } from "./TextRasterCache";
import { whiteAlphaMaskPng } from "./png";
import { roundedMask } from "./surfaces";
import type { LayoutStyle } from "../layout/flexLayout";

function decodeIndexed(bytes: Uint8Array) {
  const chunks = new Map<string, Buffer>();
  const png = Buffer.from(bytes);
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    chunks.set(
      png.toString("ascii", offset + 4, offset + 8),
      png.subarray(offset + 8, offset + 8 + length),
    );
    offset += 12 + length;
  }
  const header = chunks.get("IHDR")!;
  const width = header.readUInt32BE(0),
    height = header.readUInt32BE(4);
  expect([...header.subarray(8)]).toEqual([8, 3, 0, 0, 0]);
  const raw = inflateSync(chunks.get("IDAT")!);
  const palette = chunks.get("PLTE")!,
    alpha = chunks.get("tRNS")!;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const scan = y * (width + 1);
    if (raw[scan] !== 0) throw Error("Unexpected row filter");
    for (let x = 0; x < width; x++) {
      const index = raw[scan + x + 1];
      const offset = (y * width + x) * 4;
      pixels.set(palette.subarray(index * 3, index * 3 + 3), offset);
      pixels[offset + 3] = alpha[index];
    }
  }
  return Buffer.from(pixels);
}

it("keeps the palette private across encodes with long blank spans and dense edges", () => {
  const width = 512,
    height = 263;
  const raw = new Uint8Array((width + 1) * height);
  // More than one stored block, a long zero run, then an unaligned tail.
  for (let y = 0; y < 133; y++) raw.fill(255, y * (width + 1) + 1, (y + 1) * (width + 1));
  raw[raw.length - 1] = 128;
  const first = whiteAlphaMaskPng(width, height, raw);
  first.fill(0);
  const pixels = decodeIndexed(whiteAlphaMaskPng(width, height, raw));
  expect(pixels[3]).toBe(0);
  expect(pixels[width * 133 * 4 + 3]).toBe(255);
  expect(pixels.at(-1)).toBe(127);
});

it.each([
  [320, 180, { borderRadius: 8 }],
  [
    120.25,
    80.75,
    { borderTopLeftRadius: 19.5, borderBottomRightRadius: 51, borderBottomLeftRadius: 4 },
  ],
  [64, 64, { borderTopLeftRadius: 90, borderBottomRightRadius: 90 }],
  [2200.5, 3.5, { borderRadius: 2.5 }],
  [160, 90, {}],
] satisfies [number, number, LayoutStyle][])(
  "decodes to the full RGBA mask at %s × %s",
  (width, height, style) => {
    const mask = roundedMask(style, width, height);
    expect(
      decodeIndexed(
        whiteAlphaMaskPng(mask.width, mask.height, mask.roundedMaskScanlines!()),
      ).equals(Buffer.from(mask.pixels())),
    ).toBe(true);
  },
);

it.each([
  { width: 37, height: 31, radius: 9.5 },
  { width: 43.25, height: 33.75, radius: 12.25 },
  { width: 97, height: 37, radius: 18.5 },
  { width: 147.25, height: 69.5, radius: 21.75, display: { scale: 2 / 3, width: 63, height: 39 } },
])(
  "mirrors uniform corners exactly like four independent clips at $width × $height",
  ({ width, height, radius, display }) => {
    const mask = roundedMask({ borderRadius: radius }, width, height, display);
    const expected = new Uint8Array(mask.width * mask.height * 4).fill(255);
    for (const corner of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]) {
      const single = roundedMask(
        { ["border" + corner + "Radius"]: radius },
        width,
        height,
        display,
      ).pixels();
      for (let i = 3; i < expected.length; i += 4) expected[i] = Math.min(expected[i], single[i]);
    }
    expect(Buffer.from(mask.pixels()).equals(expected)).toBe(true);
    const png = whiteAlphaMaskPng(mask.width, mask.height, mask.roundedMaskScanlines!());
    expect(decodeIndexed(png).equals(expected)).toBe(true);
  },
);

it("uses the indexed codec at the 1024 pixel cutoff and keeps smaller masks on RGBA", () => {
  expect(roundedMask({ borderRadius: 3 }, 32, 32).roundedMaskScanlines).toBeTypeOf("function");
  expect(roundedMask({ borderRadius: 3 }, 31, 33).roundedMaskScanlines).toBeUndefined();
  expect(roundedMask({ borderRadius: 1 }, 148, 3).roundedMaskScanlines).toBeUndefined();
});

it("uses a separately loaded frontend producer without allocating RGBA and preserves lease accounting", async () => {
  // The app frontend and the SDK host bundle each evaluate the graphics module.
  vi.resetModules();
  const { roundedMask: frontendMask } = await import("./surfaces");
  const mask = frontendMask({ borderRadius: 12 }, 160, 90);
  const oracle = Buffer.from(mask.pixels());
  const pixels = vi.spyOn(mask, "pixels");
  const files: Uint8Array[] = [];
  const cache = new TextRasterCache(
    {
      mask: async () => new Uint8Array(),
      async write(name, bytes) {
        files.push(bytes);
        return "fixture:/" + name;
      },
      async delete() {},
      dispose() {},
    },
    160 * 90 * 4,
  );
  const first = await cache.acquirePixels(mask);
  const second = await cache.acquirePixels(roundedMask({ borderRadius: 12 }, 160, 90));
  expect(first.image).toEqual(second.image);
  expect(files).toHaveLength(1);
  expect(decodeIndexed(files[0]).equals(oracle)).toBe(true);
  expect(pixels).not.toHaveBeenCalled();
  await expect(cache.acquirePixels(roundedMask({ borderRadius: 2 }, 180, 100))).rejects.toThrow(
    /budget/,
  );
  first.release();
  second.release();
  cache.dispose();
});

it("keeps fractional, physically bounded HD corners pixel-identical", () => {
  const mask = roundedMask({ borderRadius: 27.25, borderTopLeftRadius: 3.5 }, 513.25, 241.5, {
    scale: 2 / 3,
    width: 224,
    height: 160,
  });
  expect([mask.width, mask.height]).toEqual([224, 160]);
  expect(
    decodeIndexed(whiteAlphaMaskPng(mask.width, mask.height, mask.roundedMaskScanlines!())).equals(
      Buffer.from(mask.pixels()),
    ),
  ).toBe(true);
});

it("preserves generic downsampling when the receiving cache has smaller bounds", async () => {
  const mask = roundedMask({ borderRadius: 12 }, 160, 90);
  const encode = vi.spyOn(mask, "roundedMaskScanlines");
  const files: Uint8Array[] = [];
  const cache = new TextRasterCache(
    {
      mask: async () => new Uint8Array(),
      async write(name, bytes) {
        files.push(bytes);
        return name;
      },
      async delete() {},
      dispose() {},
    },
    160 * 90 * 4,
    { width: 80, height: 45 },
  );
  const lease = await cache.acquirePixels(mask);
  expect(encode).not.toHaveBeenCalled();
  expect([lease.image.width, lease.image.height]).toEqual([80, 45]);
  const png = Buffer.from(files[0]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([80, 45, 6]);
  lease.release();
  cache.dispose();
});
