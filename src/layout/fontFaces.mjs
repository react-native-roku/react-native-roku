const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (code, message) => {
  throw Error(`${code}: ${message}`);
};

/** The private family assigned to a bundled font import. */
export function bundledFontFamily(uri) {
  return "rnr-font:" + uri;
}

/** Explicit physical assets, never filename conventions or synthetic styling. */
export function prepareFontFamilies(assets, families = {}) {
  if (!record(families) || Object.keys(families).length > 64)
    fail("C04_FONT_FACE_CONFIG", "Font families require a bounded declaration map");
  const result = Object.create(null);
  for (const [name, group] of Object.entries(families)) {
    if (
      !name.trim() ||
      Object.hasOwn(assets, name) ||
      !record(group) ||
      !Object.keys(group).length ||
      Object.keys(group).some((key) => !["normal", "italic"].includes(key))
    )
      fail(
        "C04_FONT_FACE_CONFIG",
        "A logical font family must have unique normal/italic face declarations",
      );
    const copied = Object.create(null);
    for (const [style, weights] of Object.entries(group)) {
      if (!record(weights) || !Object.keys(weights).length || Object.keys(weights).length > 9)
        fail("C04_FONT_FACE_CONFIG", "A font style needs explicit static weight faces");
      const faces = Object.create(null);
      for (const [weight, family] of Object.entries(weights)) {
        if (
          !/^[1-9]00$/.test(weight) ||
          typeof family !== "string" ||
          !Object.hasOwn(assets, family)
        )
          fail(
            "C04_FONT_FACE_CONFIG",
            "Each static weight must name a configured physical font asset",
          );
        faces[weight] = family;
      }
      copied[style] = Object.freeze(faces);
    }
    result[name] = Object.freeze(copied);
  }
  return Object.freeze(result);
}

/**
 * The declared weight CSS font matching (CSS Fonts 4, section 5.2) picks for a
 * requested one: for 400 to 500 the weights up to 500, then lighter, then
 * heavier; below 400 lighter, then heavier; above 500 heavier, then lighter.
 */
export function nearestFontWeight(requested, declared) {
  if (declared.includes(requested)) return requested;
  const weight = Number(requested),
    weights = declared.map(Number).sort((a, b) => a - b);
  const lighter = weights.filter((value) => value < weight).reverse(),
    heavier = weights.filter((value) => value > weight);
  const order =
    weight >= 400 && weight <= 500
      ? [
          ...heavier.filter((value) => value <= 500),
          ...lighter,
          ...heavier.filter((value) => value > 500),
        ]
      : weight < 400
        ? [...lighter, ...heavier]
        : [...heavier, ...lighter];
  return order.length ? String(order[0]) : undefined;
}

const warned = new Set();
/** Development builds say once that a font setting is not one Roku can draw. */
function degraded(code, did) {
  if (typeof __DEV__ !== "undefined" && __DEV__) report(code, did);
}
function report(code, did) {
  if (warned.has(code)) return;
  warned.add(code);
  console.warn(code, did);
}
/** Development builds say once which real face stands in for a missing one. */
function substituted(family, slant, weight, chosen) {
  const key = `${family} ${slant} ${weight}`;
  if (typeof __DEV__ === "undefined" || !__DEV__ || warned.has(key)) return;
  warned.add(key);
  console.warn(
    `[react-native-roku] Text asks for ${key}, which roku.config.json does not declare; using ${chosen}. Add the face under "fonts" to draw it.`,
  );
}

/** A group's real face nearest to the requested style: its own slant when declared, else upright. */
function groupFace(group, slant, weight) {
  const faces = group[slant] ?? group.normal ?? group.italic;
  const chosen = faces && nearestFontWeight(weight, Object.keys(faces));
  return chosen
    ? { family: faces[chosen], exact: faces === group[slant] && chosen === weight }
    : undefined;
}

/**
 * Names that React Native code uses for the platform's own font: iOS's "System",
 * CSS's "system-ui" and Android's "sans-serif" family, whose suffixed names
 * carry a weight. Roku gives apps no system font, so an undeclared one draws in
 * the app's default family. React Navigation's default theme uses them.
 */
const systemFamilyWeights = {
  System: undefined,
  "system-ui": undefined,
  "sans-serif": undefined,
  "sans-serif-condensed": undefined,
  "sans-serif-thin": "100",
  "sans-serif-light": "300",
  "sans-serif-medium": "500",
  "sans-serif-black": "900",
};

export function fontFaceFamily(family, style, assets, families, defaultFamily) {
  if (
    defaultFamily !== undefined &&
    defaultFamily !== family &&
    Object.hasOwn(systemFamilyWeights, family) &&
    !Object.hasOwn(families, family) &&
    !Object.hasOwn(assets, family)
  ) {
    const suffixWeight = systemFamilyWeights[family];
    const unweighted =
      style.fontWeight === undefined || style.fontWeight === "normal" || style.fontWeight === "400";
    return fontFaceFamily(
      defaultFamily,
      suffixWeight && unweighted ? { ...style, fontWeight: suffixWeight } : style,
      assets,
      families,
    );
  }
  const authored = style.fontWeight ?? "normal";
  let weight = authored === "normal" ? "400" : authored === "bold" ? "700" : String(authored);
  if (!/^[1-9]00$/.test(weight)) {
    degraded(
      "C04_FONT_WEIGHT",
      `fontWeight ${weight} is not normal, bold or 100 to 900 in steps of 100; the nearest face is used.`,
    );
    // A number between steps (450) or a CSS keyword takes the nearest step; anything else is regular.
    const number = Number(weight);
    weight = Number.isFinite(number)
      ? String(Math.min(9, Math.max(1, Math.round(number / 100))) * 100)
      : "400";
  }
  let slant = style.fontStyle ?? "normal";
  if (slant !== "normal" && slant !== "italic") {
    degraded(
      "C04_FONT_STYLE",
      `fontStyle ${String(slant)} is not normal or italic; the upright face is used.`,
    );
    slant = "normal";
  }
  if (Object.hasOwn(families, family)) {
    // Text layout asks on every measurement: a declared face is one lookup.
    const exact = families[family][slant]?.[weight];
    if (exact) return exact;
    // A missing weight or italic uses the nearest real face, as browsers and
    // Android do; faces are never synthesized.
    const selected = groupFace(families[family], slant, weight);
    if (!selected) fail("C04_FONT_FACE", `No configured faces for ${family}`);
    if (!selected.exact) substituted(family, slant, weight, selected.family);
    return selected.family;
  }
  if (!Object.hasOwn(assets, family)) {
    // React Native draws an unknown fontFamily in the platform's default font.
    if (defaultFamily !== undefined && defaultFamily !== family) {
      degraded(
        "C04_FONT_ASSET",
        `Text asks for the font "${family}", which roku.config.json does not package; using "${defaultFamily}". Add the file under "fonts" to draw it.`,
      );
      return fontFaceFamily(defaultFamily, style, assets, families);
    }
    fail("C04_FONT_ASSET", `No packaged font asset for ${family}`);
  }
  // Named physical families remain usable by shared controls that deliberately
  // normalize weight to 400 after selecting their own concrete face.
  if (slant === "normal" && weight === "400") return family;
  for (const group of Object.values(families)) {
    const faces = group[slant] ?? {};
    if (faces[weight] === family || (weight === "400" && Object.values(faces).includes(family)))
      return family;
  }
  // A control may select a physical weight first, then apply italic styling
  // while normalizing fontWeight to 400. Preserve that declared physical weight
  // when choosing its corresponding real italic file.
  const matches = new Set();
  if (slant === "italic")
    for (const group of Object.values(families))
      for (const [physicalWeight, asset] of Object.entries(group.normal ?? {}))
        if (asset === family && (weight === "400" || weight === physicalWeight)) {
          const selected = group.italic?.[physicalWeight];
          if (selected) matches.add(selected);
        }
  if (matches.size === 1) return matches.values().next().value;
  if (matches.size > 1)
    fail("C04_FONT_FACE", `Physical family ${family} has ambiguous italic selections`);
  // Otherwise the nearest face of the one family that declares this file, as
  // iOS resolves a weight within a named face's family. A weight left at 400
  // while the slant changes keeps the file's own weight (a control that chose
  // the file, then normalized its weight), or the file itself.
  const owners = new Set();
  for (const group of Object.values(families))
    for (const [ownSlant, faces] of Object.entries(group))
      for (const [ownWeight, asset] of Object.entries(faces))
        if (asset === family)
          owners.add(
            groupFace(group, slant, ownSlant !== slant && weight === "400" ? ownWeight : weight)
              ?.family,
          );
  owners.delete(undefined);
  const chosen = owners.size === 1 ? owners.values().next().value : family;
  if (chosen !== family || weight !== "400") substituted(family, slant, weight, chosen);
  return chosen;
}
