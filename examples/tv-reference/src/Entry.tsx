import App from "./App";
import { RendererShapes } from "./RendererShapes";
import TracedEntry from "./TracedEntry";

declare const __RNR_PERF_TRACE__: boolean;

/** The shipped example adds the opt-in shapes to the existing timed app. */
export default function Entry() {
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
    return <TracedEntry />;
  return <App shapes={RendererShapes} />;
}
