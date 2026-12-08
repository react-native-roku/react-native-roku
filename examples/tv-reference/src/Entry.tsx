import App from "./App";
import { RendererShapes } from "./RendererShapes";

/** The shipped example adds the opt-in shapes to the existing timed app. */
export default function Entry() {
  return <App shapes={RendererShapes} />;
}
