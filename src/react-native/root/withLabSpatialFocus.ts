import {
  createElement,
  Fragment,
  forwardRef,
  useId,
  useLayoutEffect,
  type ElementType,
  type ReactNode,
} from "react";
import { trackActiveSpatialControl } from "./spatialActive";

type State = { isFocused: boolean; isRootActive: boolean };
type Props = {
  children?: ReactNode | ((state: State) => ReactNode);
  viewProps?: { nativeID?: string; [key: string]: unknown };
};

function SpatialFocusObserver({
  id,
  active,
  children,
}: {
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  useLayoutEffect(() => (active ? trackActiveSpatialControl(id) : undefined), [id, active]);
  return createElement(Fragment, null, children);
}

/** Preserve the upstream component, its ref and its render prop. The observation
 * has no host nodes and subscribes only while its actual navigation root is active. */
export function withLabSpatialFocus(Upstream: ElementType) {
  return forwardRef<unknown, Props>((props, ref) => {
    const generated = useId(),
      id = props.viewProps?.nativeID ?? "rnr-lab-" + generated;
    const { children } = props;
    return createElement(Upstream, {
      ...props,
      ref,
      viewProps: { ...props.viewProps, nativeID: id },
      children: (state: State) =>
        createElement(SpatialFocusObserver, {
          id,
          active: state.isFocused && state.isRootActive,
          children: typeof children === "function" ? children(state) : children,
        }),
    });
  });
}
