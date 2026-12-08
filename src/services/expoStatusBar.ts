/** SceneGraph occupies the entire application canvas; Roku has no app status bar. */
export function StatusBar(): null {
  return null;
}

export * from "../compatibility/expoStatusBar";
