/** `react-native/Libraries/Core/Devtools/getDevServer`: a Roku bundle is never loaded from a dev server through React Native's loader. */
export default function getDevServer() {
  return { url: "http://localhost:8081/", bundleLoadedFromServer: false };
}
