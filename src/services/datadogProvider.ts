import type { ReactNode } from "react";
import { warnOnce } from "../host/degrade";

function warnUnavailable() {
  warnOnce(
    "datadog.provider",
    "RNR_DATADOG_NATIVE_UNAVAILABLE",
    "Datadog mobile telemetry is unavailable on Roku. DatadogProvider renders its children without starting telemetry.",
  );
}

export function DatadogProvider({
  children,
}: {
  children?: ReactNode;
  configuration: unknown;
  onInitialization?: () => void;
}) {
  warnUnavailable();
  return children;
}

DatadogProvider.initialize = async function initialize(_configuration: unknown): Promise<void> {
  warnUnavailable();
};
