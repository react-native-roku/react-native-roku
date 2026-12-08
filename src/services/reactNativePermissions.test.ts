import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import permissions, { PERMISSIONS, RESULTS } from "./reactNativePermissions";

const warnings = developmentWarnings();

it("answers mobile permissions without granting access or showing an auth rationale", async () => {
  const rationale = vi.fn(async () => true);
  const camera = PERMISSIONS.ANDROID.CAMERA;
  const location = PERMISSIONS.IOS.LOCATION_WHEN_IN_USE;
  const webcam = PERMISSIONS.WINDOWS.WEBCAM;
  expect([camera, location, webcam]).toEqual([
    "android.permission.CAMERA",
    "ios.permission.LOCATION_WHEN_IN_USE",
    "windows.permission.WEBCAM",
  ]);
  expect(await permissions.check(camera)).toBe(RESULTS.UNAVAILABLE);
  expect(await permissions.request(location, rationale)).toBe(RESULTS.UNAVAILABLE);
  expect(await permissions.requestMultiple([camera, location, webcam])).toEqual({
    [camera]: RESULTS.UNAVAILABLE,
    [location]: RESULTS.UNAVAILABLE,
    [webcam]: RESULTS.UNAVAILABLE,
  });
  expect(await permissions.requestNotifications(["alert"], rationale)).toEqual({
    status: RESULTS.UNAVAILABLE,
    settings: {},
  });
  expect(rationale).not.toHaveBeenCalled();
  expect(await permissions.canScheduleExactAlarms()).toBe(false);
  expect(await permissions.canUseFullScreenIntent()).toBe(false);
});

it("degrades settings and picker calls while rejecting a location accuracy result", async () => {
  await expect(permissions.openSettings("notifications")).resolves.toBeUndefined();
  await expect(permissions.openSettings()).resolves.toBeUndefined();
  await expect(permissions.openContactPicker()).resolves.toBeUndefined();
  await expect(permissions.openPhotoPicker()).resolves.toBeUndefined();
  expect(warnings.count("C32_PLATFORM_API")).toBe(3);
  await expect(permissions.checkLocationAccuracy()).rejects.toThrow("no location accuracy");
  await expect(permissions.requestLocationAccuracy({ purposeKey: "test" })).rejects.toThrow(
    "no location accuracy",
  );
});
