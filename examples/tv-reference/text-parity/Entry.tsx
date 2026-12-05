import { useState } from "react";
import RichLayout from "../rich-layout/Entry";
import { RendererShapes } from "./RendererShapes";

export default function Entry() {
  const [showLayout, setShowLayout] = useState(false);
  return showLayout ? <RichLayout /> : <RendererShapes onExit={() => setShowLayout(true)} />;
}
