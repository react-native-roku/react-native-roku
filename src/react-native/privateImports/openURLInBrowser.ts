import { warnOnce } from "../../host/degrade";

/** The React Native welcome screen asks Metro to open its documentation links. */
export default function openURLInBrowser(_url: string): void {
  warnOnce(
    "openURLInBrowser",
    "C21_WEB_BROWSER",
    "A Roku has no web browser, so the React Native welcome screen's links do not open.",
  );
}
