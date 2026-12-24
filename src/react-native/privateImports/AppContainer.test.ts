import { createElement, useContext, type ReactNode } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../../testing/RecordingSceneGraph";
import { createNativeRoot } from "../createNativeRoot";
import { RootTagContext } from "../utilities";
import AppContainer from "./AppContainer";

it("keeps the root tag and passes initial props to the wrapper around nested content", () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (s: string) => s.length * 8 }) },
  });
  const initialProps = { title: "Details" };
  const seen: unknown[] = [];
  function Wrapper(props: { initialProps?: object; children?: ReactNode }) {
    seen.push(props.initialProps);
    return props.children;
  }
  function Child() {
    seen.push(useContext(RootTagContext));
    return null;
  }
  try {
    root.render(
      createElement(
        AppContainer,
        { rootTag: 37, WrapperComponent: Wrapper, initialProps },
        createElement(AppContainer, null, createElement(Child)),
      ),
    );
    root.flush();
    expect(seen).toEqual([initialProps, 37]);
  } finally {
    root.unmount();
  }
});
