import { captureValue, sameCapturedValue } from "../../layout/layoutReuse";
import { degraded } from "../../host/degrade";
import type { LayoutStyle } from "../../layout/flexLayout";
import { RokuHostError } from "../../scene/sceneGraph.types";
import { flattenStyle, type NativeStyle } from "../styleSheet";

type Geometry = { width?: number; height?: number; transform?: readonly unknown[] };

export type FocusDirection = "up" | "right" | "down" | "left";

export type Presentation = {
  pointerEvents?: string;
  importantForAccessibility?: string;
  accessibilityElementsHidden?: boolean;
};

/** What one setNativeProps call changed, for the caller's native side effects. */
export interface ImperativeChange {
  readonly opacity?: number;
  /** The call only set style.opacity. */
  readonly opacityOnly: boolean;
  readonly geometry: boolean;
  readonly presentation: boolean;
}

const presentationKeys = [
  "pointerEvents",
  "importantForAccessibility",
  "accessibilityElementsHidden",
] as const;

/**
 * Values written through setNativeProps. Each override remembers the
 * declarative value it replaced and yields once React renders a different one.
 */
export class NativeOverrides {
  private readonly focus = new Map<string, Partial<Record<FocusDirection, number | null>>>();
  private readonly opacity = new Map<
    string,
    { value: number; baseline: unknown; initialized: boolean }
  >();
  private readonly geometry = new Map<
    string,
    {
      values: Geometry;
      baseline: LayoutStyle;
      initialized: boolean;
    }
  >();
  private readonly presentations = new Map<
    string,
    { values: Presentation; baseline: Presentation; initialized: boolean }
  >();
  private readonly declaredPresentation = new Map<string, Presentation>();
  private readonly declaredStyles = new Map<string, LayoutStyle>();

  /** No override changes layout or placement inputs. */
  get empty(): boolean {
    return !this.opacity.size && !this.geometry.size && !this.presentations.size;
  }

  set(id: string, props: Readonly<Record<string, unknown>>): ImperativeChange {
    const next = { ...this.focus.get(id) };
    let opacity: number | undefined;
    let opacityOnly = true;
    const geometry: Geometry = {};
    const prior = this.presentations.get(id);
    const presentation = { ...prior?.values };
    const baseline = { ...prior?.baseline };
    for (const [key, value] of Object.entries(props)) {
      if (key !== "style") opacityOnly = false;
      if (key === "accessibilityElementsHidden") {
        if (typeof value !== "boolean")
          throw new RokuHostError("C03_ACCESSIBILITY", "Invalid accessibility exposure");
        presentation.accessibilityElementsHidden = value;
        baseline.accessibilityElementsHidden =
          this.declaredPresentation.get(id)?.accessibilityElementsHidden;
        continue;
      }
      if (key === "pointerEvents") {
        if (!["auto", "none", "box-none", "box-only"].includes(String(value)))
          throw new RokuHostError("C03_POINTER_EVENTS", "Invalid imperative pointer exposure");
        presentation.pointerEvents = String(value);
        baseline.pointerEvents = this.declaredPresentation.get(id)?.pointerEvents;
        continue;
      }
      if (key === "importantForAccessibility") {
        if (!["auto", "yes", "no", "no-hide-descendants"].includes(String(value)))
          throw new RokuHostError("C03_ACCESSIBILITY", "Invalid accessibility exposure");
        presentation.importantForAccessibility = String(value);
        baseline.importantForAccessibility =
          this.declaredPresentation.get(id)?.importantForAccessibility;
        continue;
      }
      if (key === "style") {
        for (const [name, field] of Object.entries(flattenStyle(value as NativeStyle) ?? {})) {
          if (name !== "opacity") opacityOnly = false;
          if (
            name === "opacity" &&
            typeof field === "number" &&
            Number.isFinite(field) &&
            field >= 0 &&
            field <= 1
          )
            opacity = field;
          else if (
            (name === "width" || name === "height") &&
            typeof field === "number" &&
            Number.isFinite(field) &&
            field >= 0
          )
            geometry[name] = field;
          else if (name === "transform" && Array.isArray(field)) geometry.transform = field;
          else if (
            name === "pointerEvents" &&
            ["auto", "none", "box-none", "box-only"].includes(String(field))
          ) {
            presentation.pointerEvents = String(field);
            baseline.pointerEvents = this.declaredPresentation.get(id)?.pointerEvents;
          } else if (["opacity", "width", "height", "pointerEvents"].includes(name))
            // A style Roku applies, given a value it cannot: an invalid argument.
            throw new RokuHostError(
              "C03_IMPERATIVE_PROPS",
              `Imperative style ${name} needs a renderer binding`,
            );
          else
            degraded(
              "C03_IMPERATIVE_PROPS",
              `setNativeProps style ${name} has no renderer binding on Roku; it is ignored. Put it in the style prop instead.`,
              `C03_IMPERATIVE_PROPS:style:${name}`,
            );
        }
        continue;
      }
      const direction = {
        nextFocusUp: "up",
        nextFocusRight: "right",
        nextFocusDown: "down",
        nextFocusLeft: "left",
      }[key] as FocusDirection | undefined;
      if (!direction) {
        degraded(
          "C03_IMPERATIVE_PROPS",
          `setNativeProps prop ${key} has no renderer binding on Roku; it is ignored. Pass it as a prop instead.`,
          `C03_IMPERATIVE_PROPS:prop:${key}`,
        );
        continue;
      }
      if (
        value !== null &&
        (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
      )
        throw new RokuHostError(
          "C07_FOCUS_TAG",
          "Directional targets require a stable view tag or null",
        );
      next[direction] = value as number | null;
    }
    this.focus.set(id, next);
    this.presentations.set(id, {
      values: presentation,
      baseline,
      initialized: this.declaredPresentation.has(id),
    });
    if (Object.keys(geometry).length) {
      const previous = this.geometry.get(id),
        declared = this.declaredStyles.get(id);
      this.geometry.set(id, {
        values: { ...previous?.values, ...geometry },
        baseline: {
          ...previous?.baseline,
          ...Object.fromEntries(
            Object.keys(geometry).map((name) => [name, captureValue(declared?.[name])]),
          ),
        },
        initialized: !!declared,
      });
    }
    if (opacity !== undefined)
      this.opacity.set(id, {
        value: opacity,
        baseline: this.declaredStyles.get(id)?.opacity,
        initialized: this.declaredStyles.has(id),
      });
    return {
      opacity,
      opacityOnly,
      geometry: Object.keys(geometry).length > 0,
      presentation: Object.keys(presentation).length > 0,
    };
  }

  /** Record a view's declarative style and return it with imperative width,
   * height, transform and opacity applied while their declarative baselines hold. */
  layoutStyle(id: string, declared: LayoutStyle): LayoutStyle {
    let style = declared;
    this.declaredStyles.set(id, style);
    const geometry = this.geometry.get(id);
    if (geometry) {
      if (!geometry.initialized) {
        geometry.baseline = { ...style, transform: captureValue(style.transform) };
        geometry.initialized = true;
      }
      for (const name of ["width", "height", "transform"] as const)
        if (name in geometry.values) {
          if (sameCapturedValue(style[name], geometry.baseline[name]))
            style = { ...style, [name]: geometry.values[name] };
          else delete geometry.values[name];
        }
    }
    const override = this.opacity.get(id);
    if (override) {
      if (!override.initialized) {
        override.baseline = style.opacity;
        override.initialized = true;
      }
      if (Object.is(style.opacity, override.baseline))
        style = { ...style, opacity: override.value };
      else this.opacity.delete(id);
    }
    return style;
  }

  declareStyle(id: string, style: LayoutStyle): void {
    this.declaredStyles.set(id, style);
  }

  /** Record a view's declarative presentation and return the imperative
   * values that still apply over it. */
  presentation(id: string | undefined, declared: Presentation): Presentation | undefined {
    if (id === undefined) return undefined;
    const override = this.presentations.get(id);
    if (override && !override.initialized) {
      override.baseline = { ...declared };
      override.initialized = true;
    }
    this.declaredPresentation.set(id, declared);
    if (override)
      for (const key of presentationKeys)
        if (!Object.is(declared[key], override.baseline[key])) delete override.values[key];
    return override?.values;
  }

  /** An imperative directional target, or undefined when none was set. */
  focusTarget(id: string, direction: FocusDirection): { tag: number | null } | undefined {
    const overrides = this.focus.get(id);
    return overrides && Object.hasOwn(overrides, direction)
      ? { tag: overrides[direction] ?? null }
      : undefined;
  }

  /** Forget overrides of views that are no longer placed. */
  retainOnly(placed: ReadonlyMap<string, unknown>): void {
    for (const map of [
      this.focus,
      this.opacity,
      this.geometry,
      this.presentations,
      this.declaredStyles,
      this.declaredPresentation,
    ])
      for (const id of map.keys()) if (!placed.has(id)) map.delete(id);
  }

  clear(): void {
    this.focus.clear();
    this.opacity.clear();
    this.geometry.clear();
    this.presentations.clear();
    this.declaredPresentation.clear();
    this.declaredStyles.clear();
  }
}
