import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { BackHandler, bindNativeEnvironment } from "./environment";

const warnings = developmentWarnings();

it("leaves Back operations inert before mount and with a host that supplies no input port", () => {
  const handler = vi.fn(() => true);
  const beforeMount = BackHandler.addEventListener("hardwareBackPress", handler);
  BackHandler.exitApp();
  const unbind = bindNativeEnvironment({ viewport: { width: 800, height: 600 } });
  try {
    const outsideInputPort = BackHandler.addEventListener("hardwareBackPress", handler);
    outsideInputPort.remove();
    BackHandler.exitApp();
    beforeMount.remove();
    expect(handler).not.toHaveBeenCalled();
    expect(warnings.count("C07_INPUT_HOST")).toBe(1);
    expect(warnings.count("C07_EXIT")).toBe(1);
  } finally {
    unbind();
  }
});
