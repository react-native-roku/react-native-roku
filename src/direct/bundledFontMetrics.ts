import type { PackagedFontFace } from "../layout/packagedFontMetrics";

// Standalone renderers can supply tables at mount. Application bundles resolve
// this module to the advances staged alongside their exact packaged fonts.
const faces: Readonly<Record<string, PackagedFontFace>> | undefined = undefined;
export default faces;
