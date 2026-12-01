import { Platform } from "../environment";

const { major, minor, patch, prerelease } = Platform.constants.reactNativeVersion;

/** `react-native/package.json`: the React Native release whose API this package follows. */
export const name = "react-native";
export const version = `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ""}`;
export default { name, version };
