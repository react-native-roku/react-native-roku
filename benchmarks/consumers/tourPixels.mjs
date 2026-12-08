// Reading the adapter tour's scene and screenshot: where a named node is on the
// screen, and whether its SVG circle and gradients were drawn.

/** A named node's box on the screen: SceneGraph reports translations relative to the parent. */
export function screenBox(xml, name) {
  const pair = (value) =>
    (value ?? "{0, 0}")
      .replace(/[{}\s]/g, "")
      .split(",")
      .map(Number);
  const stack = [[0, 0]];
  for (const [, closing, attributes, selfClosing] of xml.matchAll(
    /<(\/?)[A-Za-z][\w-]*([^<>]*?)(\/?)>/g,
  )) {
    if (closing) {
      stack.pop();
      continue;
    }
    const [x, y] = pair(/\btranslation="([^"]*)"/.exec(attributes)?.[1]);
    const origin = [stack.at(-1)[0] + x, stack.at(-1)[1] + y];
    if (attributes.includes(`name="${name}"`)) {
      const [, , width, height] = pair(/\bbounds="([^"]*)"/.exec(attributes)?.[1]);
      return { x: origin[0], y: origin[1], width, height };
    }
    if (!selfClosing && !attributes.trimEnd().endsWith("?")) stack.push(origin);
  }
  return undefined;
}

const hex = (value) => [1, 3, 5].map((index) => parseInt(value.slice(index, index + 2), 16));
const distance = (a, b) => Math.max(...a.map((value, index) => Math.abs(value - b[index])));
const lerp = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t);
/** Pixel checks of the adapter tour's SVG circle and two vertical gradients. */
export function tourPixels(rgb, xml) {
  const pixel = (x, y) => {
    const offset = 3 * (Math.round(y) * 1920 + Math.round(x));
    return [...rgb.subarray(offset, offset + 3)];
  };
  const result = {};
  const svg = screenBox(xml, "tour-svg");
  if (!svg) result.svg = "FAIL not in the scene";
  else {
    const centre = pixel(svg.x + svg.width / 2, svg.y + svg.height / 2),
      corner = pixel(svg.x + 4, svg.y + 4);
    result.svg =
      distance(centre, hex("#facc15")) <= 40 && distance(corner, hex("#101014")) <= 40
        ? "PASS circle drawn"
        : `FAIL centre ${centre} corner ${corner}`;
  }
  for (const [check, name, from, to] of [
    ["linear-gradient", "tour-gradient", "#3456c0", "#c03456"],
    ["expo-linear-gradient", "tour-expo-gradient", "#34c056", "#3456c0"],
  ]) {
    const box = screenBox(xml, name);
    if (!box) {
      result[check] = "FAIL not in the scene";
      continue;
    }
    const [start, end] = [hex(from), hex(to)];
    const top = pixel(box.x + box.width / 2, box.y + box.height * 0.1),
      bottom = pixel(box.x + box.width / 2, box.y + box.height * 0.9);
    result[check] =
      distance(top, start) < distance(top, end) &&
      distance(bottom, end) < distance(bottom, start) &&
      distance(top, lerp(start, end, 0.1)) <= 60 &&
      distance(bottom, lerp(start, end, 0.9)) <= 60
        ? "PASS top to bottom"
        : `FAIL top ${top} bottom ${bottom}`;
  }
  return result;
}
