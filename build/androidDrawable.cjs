const { parser } = require("sax");

const android = "http://schemas.android.com/apk/res/android";
const xmlns = "http://www.w3.org/2000/xmlns/";
const dimension = /^(\d+(?:\.\d+)?)(?:dp|px)$/;
const number = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const pathData = /^[Mm][MmZzLlHhVvCcSsQqTtAa0-9,+.eE\s-]+$/;
const vectorAttributes = new Set([
  "width",
  "height",
  "viewportWidth",
  "viewportHeight",
  "tint",
  "alpha",
  "name",
]);
const pathAttributes = new Set(["pathData", "fillColor", "fillAlpha", "fillType", "name"]);

function color(value) {
  if (value === "@android:color/white") value = "#ffffff";
  if (value === "@android:color/black") value = "#000000";
  if (value === "@android:color/transparent") value = "#00000000";
  if (!/^#[\da-f]{3,4}$|^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)) return undefined;
  let hex = value.slice(1);
  if (hex.length < 5) hex = [...hex].map((digit) => digit.repeat(2)).join("");
  return {
    fill: "#" + hex.slice(-6),
    alpha: hex.length === 8 ? parseInt(hex.slice(0, 2), 16) / 255 : 1,
  };
}

function opacity(value = "1") {
  return number.test(value) && Number(value) <= 1 ? Number(value) : NaN;
}

/** Render the subset with plain filled paths. Resource references, groups and effects need Android. */
exports.androidDrawableSvg = function androidDrawableSvg(bytes) {
  if (bytes.length > 64 * 1024) return undefined;
  const xml = parser(true, { xmlns: true });
  let depth = 0;
  let vector;
  const paths = [];
  const reject = () => {
    throw Error("Unsupported Android drawable");
  };
  xml.onerror = reject;
  xml.ondoctype = reject;
  xml.oncdata = reject;
  xml.ontext = (text) => {
    if (text.trim()) reject();
  };
  xml.onclosetag = () => {
    depth--;
  };
  xml.onopentag = ({ local, uri, attributes }) => {
    const isVector = depth === 0 && local === "vector" && !vector;
    if (uri || (!isVector && !(depth === 1 && local === "path"))) reject();
    depth++;
    const allowed = isVector ? vectorAttributes : pathAttributes;
    const values = Object.create(null);
    for (const attr of Object.values(attributes)) {
      if (attr.uri === xmlns) continue;
      if (attr.uri !== android || !allowed.has(attr.local)) reject();
      values[attr.local] = attr.value;
    }
    if (isVector) vector = values;
    else paths.push(values);
  };
  try {
    xml.write(bytes.toString("utf8")).close();
    if (!vector || !paths.length) return undefined;
    const width = Number(dimension.exec(vector.width)?.[1]);
    const height = Number(dimension.exec(vector.height)?.[1]);
    const viewWidth = number.test(vector.viewportWidth) ? Number(vector.viewportWidth) : 0;
    const viewHeight = number.test(vector.viewportHeight) ? Number(vector.viewportHeight) : 0;
    const alpha = opacity(vector.alpha);
    const tint = vector.tint === undefined ? undefined : color(vector.tint);
    if (
      !(
        width > 0 &&
        width <= 1024 &&
        height > 0 &&
        height <= 1024 &&
        viewWidth > 0 &&
        viewHeight > 0 &&
        Number.isFinite(viewWidth) &&
        Number.isFinite(viewHeight) &&
        Number.isFinite(alpha)
      ) ||
      (vector.tint !== undefined && !tint)
    )
      return undefined;
    const rendered = paths.map((path) => {
      const fill = color(path.fillColor);
      const fillAlpha = opacity(path.fillAlpha);
      const rule = path.fillType === "evenOdd" ? "evenodd" : "nonzero";
      if (
        !pathData.test(path.pathData) ||
        !fill ||
        !Number.isFinite(fillAlpha) ||
        (path.fillType !== undefined && path.fillType !== "evenOdd" && path.fillType !== "nonZero")
      )
        reject();
      return `<path d="${path.pathData}" fill="${(tint ?? fill).fill}" fill-rule="${rule}" fill-opacity="${fill.alpha * fillAlpha}"/>`;
    });
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${viewWidth} ${viewHeight}" preserveAspectRatio="none"><g opacity="${alpha * (tint?.alpha ?? 1)}">${rendered.join("")}</g></svg>`,
    );
  } catch {
    return undefined;
  }
};
