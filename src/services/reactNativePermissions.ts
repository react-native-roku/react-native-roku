import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

type Platform = "android" | "ios" | "windows";
type PlatformPermission<Name extends Platform> = `${Name}.permission.${string}`;
export type AndroidPermission = PlatformPermission<"android">;
export type IOSPermission = PlatformPermission<"ios">;
export type WindowsPermission = PlatformPermission<"windows">;
export type Permission = AndroidPermission | IOSPermission | WindowsPermission;

function permissionNames<Name extends Platform>(platform: Name) {
  return new Proxy({} as Record<string, PlatformPermission<Name>>, {
    get(_target, key) {
      if (typeof key === "string" && /^[A-Z][A-Z0-9_]*$/.test(key))
        return `${platform}.permission.${key}`;
    },
  });
}
export const PERMISSIONS = Object.freeze({
  ANDROID: permissionNames("android"),
  IOS: permissionNames("ios"),
  WINDOWS: permissionNames("windows"),
});

export const RESULTS = Object.freeze({
  UNAVAILABLE: "unavailable",
  BLOCKED: "blocked",
  DENIED: "denied",
  GRANTED: "granted",
  LIMITED: "limited",
} as const);
export type PermissionStatus = (typeof RESULTS)[keyof typeof RESULTS];
export type RationaleObject = {
  title: string;
  message: string;
  buttonPositive: string;
  buttonNegative?: string;
};
export type Rationale = RationaleObject | (() => Promise<boolean>);
export type LocationAccuracy = "full" | "reduced";
export type LocationAccuracyOptions = { purposeKey: string };
export type NotificationOption =
  "alert" | "badge" | "sound" | "carPlay" | "criticalAlert" | "provisional" | "providesAppSettings";
export type NotificationSettings = Partial<
  Record<NotificationOption | "lockScreen" | "notificationCenter", boolean>
>;
export type NotificationsResponse = { status: PermissionStatus; settings: NotificationSettings };

export async function check(_permission: Permission): Promise<PermissionStatus> {
  return RESULTS.UNAVAILABLE;
}
export async function checkMultiple<Value extends Permission>(
  permissions: readonly Value[],
): Promise<Record<Value, PermissionStatus>> {
  return Object.fromEntries(permissions.map((name) => [name, RESULTS.UNAVAILABLE])) as Record<
    Value,
    PermissionStatus
  >;
}
export async function request(permission: Permission, _rationale?: Rationale) {
  return check(permission);
}
export const requestMultiple = checkMultiple;
export async function checkNotifications(): Promise<NotificationsResponse> {
  return { status: RESULTS.UNAVAILABLE, settings: {} };
}
export async function requestNotifications(
  _options?: readonly NotificationOption[],
  _rationale?: Rationale,
) {
  return checkNotifications();
}
export async function canScheduleExactAlarms(): Promise<boolean> {
  return false;
}
export async function canUseFullScreenIntent(): Promise<boolean> {
  return false;
}

function unavailable(operation: string): void {
  degraded(
    "C32_PLATFORM_API",
    `Roku cannot ${operation}; nothing is opened.`,
    `permissions:${operation}`,
  );
}
export async function openSettings(
  _type?: "application" | "alarms" | "fullscreen" | "notifications",
) {
  unavailable("open mobile permission settings");
}
export async function openContactPicker() {
  unavailable("open a contact picker");
}
export async function openPhotoPicker() {
  unavailable("open a photo picker");
}

export async function checkLocationAccuracy(): Promise<LocationAccuracy> {
  throw new RokuHostError("C32_PLATFORM_API", "Roku has no location accuracy to report");
}
export async function requestLocationAccuracy(_options: LocationAccuracyOptions) {
  return checkLocationAccuracy();
}

export default Object.freeze({
  PERMISSIONS,
  RESULTS,
  canScheduleExactAlarms,
  canUseFullScreenIntent,
  check,
  checkLocationAccuracy,
  checkMultiple,
  checkNotifications,
  openContactPicker,
  openPhotoPicker,
  openSettings,
  request,
  requestLocationAccuracy,
  requestMultiple,
  requestNotifications,
});
