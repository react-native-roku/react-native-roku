import {
  createElement,
  useContext,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import { View } from "../primitives";
import { RootTagContext } from "../utilities";

interface ContainerProps {
  children?: ReactNode;
  rootTag?: number;
  rootViewStyle?: ComponentProps<typeof View>["style"];
  initialProps?: object;
  WrapperComponent?: ComponentType<{ children?: ReactNode; initialProps?: object }> | null;
}

/** A nested container shares the current root unless the host supplied its own tag. */
export default function AppContainer({
  rootTag,
  rootViewStyle,
  initialProps,
  WrapperComponent,
  children,
}: ContainerProps) {
  const parent = useContext(RootTagContext);
  const content = WrapperComponent
    ? createElement(WrapperComponent, { initialProps }, children)
    : children;
  return createElement(
    RootTagContext.Provider,
    { value: rootTag ?? parent },
    createElement(
      View,
      { pointerEvents: "box-none", style: rootViewStyle ?? { flex: 1 } },
      content,
    ),
  );
}
