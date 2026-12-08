import { EventEmitter, type EventSubscription } from "./expoModulesCore";

/**
 * `expo/devtools` on Roku. The dev tools plugin client talks to Expo's dev
 * server over a WebSocket, which a Roku channel does not open. A client here
 * is never connected: messages are dropped, listeners are accepted and never
 * called, and `useDevToolsPluginClient` stays `null` as it does before a
 * connection exists. Packages that offer a dev tools panel (expo-sqlite) keep
 * working without it.
 */
export type ConnectionInfo = { devServer: string; wsStore?: unknown };
export type DevToolsPluginClientOptions = {
  websocketBinaryType?: "arraybuffer" | "blob";
  [key: string]: unknown;
};

export class DevToolsPluginClient {
  readonly connectionInfo: ConnectionInfo;
  protected readonly emitter = new EventEmitter<Record<string, (params: any) => void>>();
  constructor(
    connectionInfo: ConnectionInfo = { devServer: "" },
    _options?: DevToolsPluginClientOptions,
  ) {
    this.connectionInfo = connectionInfo;
  }
  async initAsync(): Promise<void> {}
  async closeAsync(): Promise<void> {}
  /** Dropped: no dev server is connected. */
  sendMessage(_method: string, _params: unknown): void {}
  addMessageListener(method: string, listener: (params: any) => void): EventSubscription {
    return this.emitter.addListener(method, listener);
  }
  addMessageListenerOnce(method: string, listener: (params: any) => void): void {
    const subscription = this.emitter.addListener(method, (params) => {
      subscription.remove();
      listener(params);
    });
  }
  isConnected(): boolean {
    return false;
  }
}

/** Resolves an unconnected client. */
export async function getDevToolsPluginClientAsync(
  _pluginName: string,
  _options?: DevToolsPluginClientOptions,
): Promise<DevToolsPluginClient> {
  return new DevToolsPluginClient();
}
export const unstable_createDevToolsPluginClient = async (
  connectionInfo: ConnectionInfo,
  options?: DevToolsPluginClientOptions,
): Promise<DevToolsPluginClient> => new DevToolsPluginClient(connectionInfo, options);
export function cleanupDevToolsPluginInstances(): void {}
/** No connection exists, so the client is `null`. */
export const useDevToolsPluginClient = (
  _pluginName: string,
  _options?: DevToolsPluginClientOptions,
): DevToolsPluginClient | null => null;
export function setEnableLogging(_enabled: boolean): void {}
export const unstable_getConnectionInfo = (): ConnectionInfo => ({ devServer: "" });

export * from "../compatibility/expoDevtools";
