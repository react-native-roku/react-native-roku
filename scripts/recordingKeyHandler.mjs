import { createRokuHost } from "north-star-candidate-sdk-host";

// Build the candidate's native root inside the restricted render child. Its
// lifecycle stays idle; the normal host journey mounts the frontend once.
export function candidateKeyHandlerClaimsFocus(config) {
  const root = createRokuHost({
    components: {
      AppControl: "RNRAppControl",
      TextRaster: "RNRTextRaster",
      TextRasterTask: "RNRTextRasterTask",
      DeviceFacts: "RNRDeviceFacts",
      DeviceFactsTask: "RNRDeviceFactsTask",
    },
    viewport: config.viewport,
    fonts: config.fonts,
  });
  if (root?.handleAllKeys !== true)
    throw Error(
      "Device timing needs a classic SDK KeyHandler with handleAllKeys in the installed runtime",
    );
  return root.gainFocus === true;
}
