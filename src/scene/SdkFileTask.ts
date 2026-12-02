import { filePath, type DeviceFiles, type FileRequest } from "../services/deviceFiles";
import type { SceneGraphPort } from "./sceneGraph.types";
import { SdkRequestNode } from "./SdkRequestNode";

export class SdkFileTask implements DeviceFiles {
  private readonly transport: SdkRequestNode;
  constructor(scene: SceneGraphPort, component: string) {
    this.transport = new SdkRequestNode(scene, component, true);
  }
  async request(request: FileRequest) {
    const write = ["write", "mkdir", "delete", "move"].includes(request.op);
    return this.transport.request({
      ...request,
      uri: filePath(request.uri, write, true),
      ...("to" in request ? { to: filePath(request.to, true, true) } : {}),
    });
  }
  readRange(uri: string, position: number, length: number) {
    return this.request({ op: "readRange", uri, position, length });
  }
  hash(uri: string, algorithm: string) {
    return this.request({ op: "hash", uri, algorithm });
  }
  dispose() {
    this.transport.dispose();
  }
}
