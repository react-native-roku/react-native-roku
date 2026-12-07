import { createElement, type ComponentType, type ReactElement } from "react";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
type Props = Record<string, unknown>;
type Provider = () => ComponentType<Props>;
type Runnable = (parameters: Props, displayMode?: number) => void;
type Registered = Runnable & { componentProvider?: Provider };
const applications = new Map<string, Registered>();
const sections = new Set<string>();
/** Tracks an interactive startup dialog. Pass it as a ref or return its cleanup from a layout effect. */
export function beginLaunchDialog(view?: object | null): (() => void) | undefined {
  if (view !== null) return globalThis.__rnrLaunchComplete?.startDialog?.();
}

let instrument: (provider: Provider) => ComponentType<Props> = (provider) => provider();
let wrapper: ((parameters: Props) => ComponentType<Props> | null) | undefined;
const invalidRoot = (): never => {
  throw new RokuHostError(
    "C01_APP_REGISTRY",
    "Use the mounted Roku host to create, change or retire a registered component root.",
  );
};
function missingApp(key: string): never {
  throw new RokuHostError("R01_APP_REGISTRY", `Application ${key} has not been registered`);
}
function registerRunnable(key: string, run: Registered) {
  if (!key.trim() || typeof run !== "function")
    throw new RokuHostError("R01_APP_REGISTRY", "An application needs a name and runnable.");
  applications.set(key, run);
  sections.delete(key);
  return key;
}
function registerComponent<P extends object>(
  key: string,
  provider: () => ComponentType<P>,
  section = false,
): string {
  if (typeof provider !== "function")
    throw new RokuHostError("R01_APP_REGISTRY", "An application needs a component provider.");
  registerRunnable(
    key,
    Object.assign(() => invalidRoot(), { componentProvider: provider as unknown as Provider }),
  );
  if (section) sections.add(key);
  return key;
}
const background = (_key: string | number, _provider: unknown) =>
  degraded(
    "R01_APP_REGISTRY",
    "Roku has no Android headless task scheduler; the task provider will not run.",
    "AppRegistry.headless",
  );
/** The SDK owns component root lifetime. Apps can register providers and explicitly run ordinary JavaScript runnables. */
export const AppRegistry = Object.freeze({
  registerComponent,
  registerRunnable,
  registerConfig(
    config: readonly { appKey: string; component?: Provider; run?: Runnable; section?: boolean }[],
  ) {
    for (const entry of config) {
      if (entry.run) registerRunnable(entry.appKey, entry.run);
      else if (entry.component) registerComponent(entry.appKey, entry.component, entry.section);
      else
        throw new RokuHostError(
          "R01_APP_REGISTRY",
          "Each app config needs a component or a runnable.",
        );
    }
  },
  registerSection(key: string, provider: Provider) {
    registerComponent(key, provider, true);
  },
  getSectionKeys: () => [...sections],
  getSections: () => Object.fromEntries([...sections].map((key) => [key, applications.get(key)!])),
  getRegistry: () => ({ sections: [...sections], runnables: Object.fromEntries(applications) }),
  getAppKeys: () => [...applications.keys()],
  getRunnable: (key: string) => applications.get(key),
  unregisterComponent: (key: string) => {
    sections.delete(key);
    return applications.delete(key);
  },
  runApplication(key: string, parameters: Props, displayMode?: number) {
    const run = applications.get(key);
    if (!run) missingApp(key);
    run(parameters, displayMode);
  },
  registerHeadlessTask: background as (key: string, provider: unknown) => void,
  registerCancellableHeadlessTask: background as (
    key: string,
    provider: unknown,
    cancel: unknown,
  ) => void,
  cancelHeadlessTask: background as (id: number, key: string) => void,
  startHeadlessTask(_id: number, _key: string, _data: unknown): never {
    throw new RokuHostError("C01_APP_REGISTRY", "The host cannot start an Android headless task.");
  },
  setSurfaceProps: (_key: string, _params: Props, _mode?: number) => invalidRoot(),
  unmountApplicationComponentAtRootTag: (_tag: number) => invalidRoot(),
  setComponentProviderInstrumentationHook(hook: (provider: Provider) => ComponentType<Props>) {
    instrument = hook;
  },
  setWrapperComponentProvider(provider: (parameters: Props) => ComponentType<Props> | null) {
    wrapper = provider;
  },
  setRootViewStyleProvider(_provider: unknown) {
    degraded(
      "R01_APP_REGISTRY",
      "The Roku host owns the root viewport; style the outermost rendered View instead.",
      "AppRegistry.rootViewStyle",
    );
  },
});
export function registeredApplication(
  key: string,
  initialProps: Record<string, unknown> = {},
): ReactElement {
  const provider = applications.get(key)?.componentProvider;
  if (!provider) missingApp(key);
  const element = createElement(instrument(provider), initialProps);
  const Wrapper = wrapper?.({ initialProps });
  return Wrapper ? createElement(Wrapper, initialProps, element) : element;
}
