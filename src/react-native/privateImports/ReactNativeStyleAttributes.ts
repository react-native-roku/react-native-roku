import { processColor } from "../processColor";

// Codegen reads the named descriptor. The text host resolves font families
// during layout, so React Native callers can pass the family through unchanged.
export const colorAttribute = Object.freeze({ process: processColor });
export default Object.freeze({
  backgroundColor: colorAttribute,
  color: colorAttribute,
  fontFamily: true,
});
