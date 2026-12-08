// Writes a large TV app's source: 1,500 modules shaped like a real app's.
//
// 40 screens are imported by one navigator table, as an app with a stack of
// screens imports them. Each screen renders a dozen components, data and a
// hook; components render other components, call hooks and utilities and use
// StyleSheet styles; data modules build their lists at module scope, as
// catalog tables and translations do. About 1.5 MB of TypeScript. Every module
// is reachable from the navigator, so no bundler drops it.
//
// The large fixture times the cold start and the first screens of an app this
// size; a regression in module evaluation, bytecode loading or lazy
// compilation shows up there and not in the small starter. The large-lazy
// fixture loads screens with React.lazy, the pattern the docs recommend.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const largeAppShape = Object.freeze({
  screens: 40,
  components: 500,
  hooks: 160,
  utilities: 360,
  styles: 240,
  data: 196,
  // theme, strings, the navigator table and the entry's screen frame.
  shared: 4,
});
export const largeAppModules = Object.values(largeAppShape).reduce((sum, count) => sum + count, 0);

const words = [
  "river",
  "summit",
  "harbor",
  "meadow",
  "lantern",
  "orbit",
  "canyon",
  "ember",
  "glacier",
  "willow",
  "signal",
  "atlas",
];
const word = (n) => words[n % words.length];
const title = (n) => `${word(n)[0].toUpperCase()}${word(n).slice(1)} ${word(n * 7 + 3)}`;
/** The module index a module imports, wrapped into range. */
const child = (index, n, count) => (index * 2 + n) % count;

function component(i, { components, hooks, utilities, styles }) {
  const a = child(i, 1, components),
    b = child(i, 2, components);
  const style = i % styles,
    hook = i % hooks,
    utility = i % utilities;
  // Components 2i+1 and 2i+2 make every component reachable from component 0;
  // the leaves wrap to lower indexes but only render below depth 0, so there
  // is no infinite render.
  return `import { Pressable, Text, View } from "react-native";
import { styles } from "../styles/s${style}";
import { useH${hook} } from "../hooks/useH${hook}";
import { format${utility} } from "../utils/u${utility}";
${a === i ? "" : `import { C${a} } from "./c${a}";\n`}${b === i || b === a ? "" : `import { C${b} } from "./c${b}";\n`}
export interface C${i}Props {
  readonly depth?: number;
  readonly label?: string;
  readonly id?: string;
  readonly onPress?: () => void;
}

/** ${title(i)}: a card with a title, an optional action and nested cards. */
export function C${i}({ depth = 0, label = "${title(i)}", id, onPress }: C${i}Props) {
  const value = useH${hook}(label);
  const nested = depth > 0;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{format${utility}(value)}</Text>
      {onPress ? (
        <Pressable
          nativeID={id}
          hasTVPreferredFocus={id !== undefined}
          onPress={onPress}
          style={({ focused }) => [styles.button, focused && styles.focused]}
        >
          <Text style={styles.label}>Open</Text>
        </Pressable>
      ) : null}
      {nested ? (
        <View style={styles.row}>
          ${a === i ? "" : `<C${a} depth={depth - 1} />`}
          ${b === i || b === a ? "" : `<C${b} depth={depth - 1} label="${title(b + 1)}" />`}
        </View>
      ) : null}
    </View>
  );
}
`;
}

function hook(i, { utilities }) {
  const utility = (i * 3) % utilities;
  return `import { useMemo, useState } from "react";
import { slug${utility} } from "../utils/u${utility}";

/** A label with this hook's suffix, memoized like a derived value in an app. */
export function useH${i}(input: string): string {
  const [count] = useState(${i % 7});
  return useMemo(
    () => (count ? \`\${input} · \${slug${utility}(input).length + count}\` : input),
    [input, count],
  );
}
`;
}

function utility(i, { utilities }) {
  const a = child(i, 1, utilities),
    b = child(i, 2, utilities);
  const leaf = i * 2 + 1 >= utilities;
  // Utilities 2i+1 and 2i+2 make every utility reachable from utility 0; the
  // leaves call nothing, so the calls end.
  return `${leaf ? "" : `import { format${a} } from "./u${a}";\nimport { slug${b} } from "./u${b}";\n`}
export const TABLE${i} = Object.freeze([${Array.from({ length: 12 }, (_, n) => (i * 31 + n * 17) % 997).join(", ")}]);

/** Shortens a title for a card, as an app's formatter does. */
export function format${i}(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length > 48) return trimmed.slice(0, 47) + "…";
  ${leaf ? "return trimmed;" : `return trimmed.length % ${(i % 5) + 2} === 0 ? format${a}(trimmed) : trimmed;`}
}

/** A lowercase, dash-separated form of a title. */
export function slug${i}(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  ${leaf ? "return slug;" : `return slug.length > 64 ? slug${b}(slug.slice(0, 64)) : slug;`}
}

/** The checksum of a list of numbers against this module's table. */
export function score${i}(values: readonly number[]): number {
  let total = 0;
  for (let index = 0; index < values.length; index++)
    total = (total * 31 + values[index]! * TABLE${i}[index % TABLE${i}.length]!) % 65521;
  return total;
}
`;
}

function style(i) {
  return `import { StyleSheet } from "react-native";
import { theme } from "../theme";

export const styles = StyleSheet.create({
  box: {
    padding: ${4 + (i % 4)},
    margin: 4,
    borderRadius: 8,
    backgroundColor: theme.surface[${i} % theme.surface.length],
  },
  row: { flexDirection: "row", gap: ${4 + (i % 3)} },
  title: { fontSize: ${16 + (i % 4)}, color: theme.text },
  label: { fontSize: 16, color: theme.muted },
  button: {
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: theme.button,
  },
  focused: { backgroundColor: theme.focus },
});
`;
}

function data(i) {
  const items = Array.from({ length: 20 }, (_, n) => {
    const k = i * 20 + n;
    return `  {
    id: "d${i}-${n}",
    title: "${title(k)}",
    subtitle: "Season ${(k % 6) + 1} · ${(k % 50) + 10} min · ${word(k + 5)}",
    tags: ["${word(k + 1)}", "${word(k + 2)}", "${1990 + (k % 35)}"],
    rating: ${(k % 50) / 10},
  },`;
  }).join("\n");
  return `import { strings } from "../strings";

export interface Item {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly tags: readonly string[];
  readonly rating: number;
}

export const items: readonly Item[] = [
${items}
];

/** The list sorted by rating, built when the module loads, as apps index their data. */
export const ranked = [...items].sort((a, b) => b.rating - a.rating);
export const label = \`\${strings.en.more} (\${items.length})\`;
`;
}

function screen(s, { screens, components, data: dataCount }) {
  const used = Array.from({ length: 12 }, (_, n) => (s * 12 + n) % components);
  const lists = Array.from({ length: 5 }, (_, n) => (s * 5 + n) % dataCount);
  return `import { Text, View } from "react-native";
${used.map((c) => `import { C${c} } from "../components/c${c}";`).join("\n")}
${lists.map((d) => `import * as d${d} from "../data/d${d}";`).join("\n")}
import { useH${s % 160} } from "../hooks/useH${s % 160}";
import { styles } from "../styles/s${s}";

/** Screen ${s}: a grid of cards and the start of five lists. Open goes to the next screen. */
export function Screen${s}({ onOpen }: { readonly onOpen: (next: number) => void }) {
  const heading = useH${s % 160}("${title(s)}");
  const rows = [${lists.map((d) => `...d${d}.ranked.slice(0, 2)`).join(", ")}];
  return (
    <View style={styles.box}>
      <Text nativeID="large-title" style={{ fontSize: 32, color: "#ffffff" }}>
        ${s === 0 ? "Large app ready" : `Screen ${s}`}
      </Text>
      <Text style={styles.title}>{heading}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <C${used[0]} depth={1} id="large-open" onPress={() => onOpen(${(s + 1) % screens})} />
${used
  .slice(1)
  .map((c, n) => `        <C${c} depth={${n < 5 ? 1 : 0}} />`)
  .join("\n")}
      </View>
      {rows.map((row) => (
        <Text key={row.id} style={styles.label}>
          {\`\${row.title} · \${row.subtitle}\`}
        </Text>
      ))}
      <Text style={styles.label}>{[${lists.map((d) => `d${d}.label`).join(", ")}].join(" · ")}</Text>
    </View>
  );
}
`;
}

const shared = (shape, lazy) => ({
  "theme.ts": `export const theme = Object.freeze({
  background: "#101014",
  surface: ["#1c1c22", "#20202a", "#242430", "#1a1f2a"],
  text: "#ffffff",
  muted: "#b0b0c0",
  button: "#303040",
  focus: "#3456c0",
});
`,
  "strings.ts": `export const strings = Object.freeze({
${["en", "es", "fr", "de", "pt", "it"]
  .map(
    (language, n) =>
      `  ${language}: Object.freeze({ more: "${["More", "Más", "Plus", "Mehr", "Mais", "Altro"][n]}", play: "Play ${language}", resume: "Resume ${language}", settings: "Settings ${language}" }),`,
  )
  .join("\n")}
});
`,
  "screens.ts": lazy
    ? `import { lazy, type ComponentType } from "react";
import { Screen0 } from "./screens/Screen0";

/** The first screen loads with the app; React.lazy loads each other one when it opens. */
export const screens: readonly ComponentType<{ readonly onOpen: (next: number) => void }>[] = [
  Screen0,
${Array.from(
  { length: shape.screens - 1 },
  (_, n) =>
    `  lazy(() => import("./screens/Screen${n + 1}").then((module) => ({ default: module.Screen${n + 1} }))),`,
).join("\n")}
];
`
    : `import type { ComponentType } from "react";
${Array.from({ length: shape.screens }, (_, s) => `import { Screen${s} } from "./screens/Screen${s}";`).join("\n")}

/** Every screen, as a navigator imports them. */
export const screens: readonly ComponentType<{ readonly onOpen: (next: number) => void }>[] = [
${Array.from({ length: shape.screens }, (_, s) => `  Screen${s},`).join("\n")}
];
`,
  "Frame.tsx": `import type { ReactNode } from "react";
import { View } from "react-native";
import { theme } from "./theme";

/** The app's frame around the current screen. */
export function Frame({ children }: { readonly children: ReactNode }) {
  return (
    <View style={{ width: 1920, height: 1080, padding: 48, backgroundColor: theme.background }}>
      {children}
    </View>
  );
}
`,
});

/**
 * Writes the generated modules into `directory` (for example the app's
 * src/large). With `lazy`, the navigator loads every screen but the first with
 * React.lazy, as a large app should.
 */
export function writeLargeApp(directory, { lazy = false } = {}) {
  const shape = largeAppShape;
  const files = new Map(Object.entries(shared(shape, lazy)));
  for (let i = 0; i < shape.components; i++) files.set(`components/c${i}.tsx`, component(i, shape));
  for (let i = 0; i < shape.hooks; i++) files.set(`hooks/useH${i}.ts`, hook(i, shape));
  for (let i = 0; i < shape.utilities; i++) files.set(`utils/u${i}.ts`, utility(i, shape));
  for (let i = 0; i < shape.styles; i++) files.set(`styles/s${i}.ts`, style(i));
  for (let i = 0; i < shape.data; i++) files.set(`data/d${i}.ts`, data(i));
  for (let s = 0; s < shape.screens; s++) files.set(`screens/Screen${s}.tsx`, screen(s, shape));
  for (const [name, source] of files) {
    mkdirSync(join(directory, name, ".."), { recursive: true });
    writeFileSync(join(directory, name), source);
  }
  return files;
}
