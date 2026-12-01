import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { AppRegistry, registeredApplication } from "./AppRegistry";

it("registers components, sections and JavaScript runnables and exposes defensive snapshots", () => {
  const provider = () => () => null,
    run = vi.fn();
  try {
    AppRegistry.registerConfig([
      { appKey: "one", component: provider, section: true },
      { appKey: "two", run },
    ]);
    AppRegistry.registerSection("three", provider);
    expect(AppRegistry.getSectionKeys()).toEqual(["one", "three"]);
    expect(Object.keys(AppRegistry.getSections())).toEqual(["one", "three"]);
    const snapshot = AppRegistry.getRegistry();
    delete snapshot.runnables["one"];
    snapshot.sections.length = 0;
    expect(AppRegistry.getRunnable("one")?.componentProvider).toBe(provider);
    expect(AppRegistry.registerRunnable("three", run)).toBe("three");
    expect(AppRegistry.getSectionKeys()).toEqual(["one"]);
    AppRegistry.runApplication("two", { fixture: 1 }, 2);
    expect(run).toHaveBeenCalledExactlyOnceWith({ fixture: 1 }, 2);
    expect(() => AppRegistry.registerConfig([{ appKey: "bad" }])).toThrow("R01_APP_REGISTRY");
    expect(() => AppRegistry.runApplication("one", {})).toThrow("C01_APP_REGISTRY");
  } finally {
    for (const k of ["one", "two", "three"]) AppRegistry.unregisterComponent(k);
  }
});

it("uses a provider hook and wrapper during application creation, and rejects unsupported native surface operations", () => {
  const app = () => null,
    provider = () => app,
    wrapper = () => null,
    hook = vi.fn<Parameters<typeof AppRegistry.setComponentProviderInstrumentationHook>[0]>(
      (source) => source(),
    ),
    style = vi.fn(),
    task = vi.fn();
  AppRegistry.registerComponent("wrapped", provider);
  try {
    AppRegistry.setComponentProviderInstrumentationHook(hook);
    AppRegistry.setWrapperComponentProvider(() => wrapper);
    AppRegistry.setRootViewStyleProvider(style);
    const element = registeredApplication("wrapped", { name: "Example" });
    expect(hook).toHaveBeenCalledWith(provider);
    expect(element.type).toBe(wrapper);
    expect(element.props).toMatchObject({
      children: createElement(app, { name: "Example" } as never),
    });
    expect(style).not.toHaveBeenCalled();
    AppRegistry.registerHeadlessTask("bg", task);
    AppRegistry.registerCancellableHeadlessTask("cancel", task, task);
    AppRegistry.cancelHeadlessTask(1, "cancel");
    expect(() => AppRegistry.startHeadlessTask(1, "bg", {})).toThrow("C01_APP_REGISTRY");
    expect(task).not.toHaveBeenCalled();
    expect(() => AppRegistry.setSurfaceProps("wrapped", { name: "different" })).toThrow(
      "C01_APP_REGISTRY",
    );
    expect(() => AppRegistry.unmountApplicationComponentAtRootTag(1)).toThrow("C01_APP_REGISTRY");
  } finally {
    AppRegistry.setComponentProviderInstrumentationHook((fn) => fn());
    AppRegistry.setWrapperComponentProvider(() => null);
    AppRegistry.unregisterComponent("wrapped");
  }
});
