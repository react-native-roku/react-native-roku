import { filePath, type DeviceFiles, type FileRequest } from "../services/deviceFiles";
import type { SceneGraphPort } from "./sceneGraph.types";

/** A file mutation resolves only after the native task reports the operation's result. */
export class SdkFileTask implements DeviceFiles {
  private next = Promise.resolve();
  private retired = false;
  private cancel?: () => void;
  constructor(
    private scene: SceneGraphPort,
    private component: string,
  ) {}
  request(request: FileRequest): Promise<unknown> {
    const run = this.next.then(() => this.run(request));
    this.next = run.then(
      () => {},
      () => {},
    );
    return run;
  }
  dispose() {
    this.retired = true;
    this.cancel?.();
  }
  private run(request: FileRequest) {
    if (this.retired) throw new Error("File service has retired");
    const write = ["write", "mkdir", "delete", "move"].includes(request.op);
    const packet = {
      ...request,
      uri: filePath(request.uri, write, true),
      ...("to" in request ? { to: filePath(request.to, true, true) } : {}),
    };
    return new Promise<unknown>((resolve, reject) => {
      const scene = this.scene,
        node = scene.create(this.component);
      let settled = false;
      let unsubscribe: (() => void) | undefined,
        inserted = false;
      const done = (error?: Error, value?: unknown) => {
        if (settled) return;
        settled = true;
        this.cancel = undefined;
        clearTimeout(timer);
        try {
          scene.batch(() => {
            unsubscribe?.();
            if (inserted) {
              scene.set(node, "control", "STOP");
              scene.remove(scene.root, node);
            }
          });
        } catch (failure) {
          reject(failure);
          return;
        }
        if (error) reject(error);
        else resolve(value);
      };
      this.cancel = () => done(new Error("File operation interrupted"));
      const timer = setTimeout(() => done(new Error("File operation timed out")), 30000);
      try {
        scene.batch(() => {
          scene.insert(scene.root, node);
          inserted = true;
          unsubscribe = scene.subscribe(node, "reply", (value) => {
            try {
              const answer = JSON.parse(String(value));
              if (answer.ok === true) done(undefined, answer.value);
              else done(new Error(String(answer.error ?? "File operation failed")));
            } catch (err) {
              done(err instanceof Error ? err : new Error(String(err)));
            }
          });
          scene.set(node, "request", JSON.stringify(packet));
          scene.set(node, "control", "RUN");
        });
      } catch (err) {
        done(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}
