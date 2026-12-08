import {
  filePath,
  type DeviceFiles,
  type FileProgress,
  type FileRequest,
} from "../services/deviceFiles";
import type { SceneGraphPort } from "./sceneGraph.types";
import { SdkRequestNode } from "./SdkRequestNode";

export class SdkFileTask implements DeviceFiles {
  private readonly transport: SdkRequestNode;
  private readonly downloads: SdkRequestNode;
  constructor(scene: SceneGraphPort, component: string) {
    this.transport = new SdkRequestNode(scene, component, true);
    this.downloads = new SdkRequestNode(scene, component, true);
  }
  async request(request: FileRequest, progress?: FileProgress) {
    const write = ["write", "mkdir", "delete", "move", "download"].includes(request.op);
    const transport = request.op === "download" ? this.downloads : this.transport;
    const onProgress = request.op === "download" ? progress : undefined;
    return transport.request(
      {
        ...request,
        uri: filePath(request.uri, write, true),
        ...("to" in request ? { to: filePath(request.to, true, true) } : {}),
        ...(request.op === "download"
          ? { stagingUri: filePath(request.stagingUri, true, true) }
          : {}),
        ...(onProgress && { reportProgress: true }),
      },
      onProgress,
    );
  }
  readRange(uri: string, position: number, length: number) {
    return this.request({ op: "readRange", uri, position, length });
  }
  hash(uri: string, algorithm: string) {
    return this.request({ op: "hash", uri, algorithm });
  }
  dispose() {
    this.transport.dispose();
    this.downloads.dispose();
  }
}
