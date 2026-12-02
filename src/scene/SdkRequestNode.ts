import type { SceneGraphPort } from "./sceneGraph.types";

/** Serializes native requests and retires every observer and node on completion. */
export class SdkRequestNode {
  private next = Promise.resolve();
  private retired = false;
  private cancel?: () => void;
  constructor(
    private scene: SceneGraphPort,
    private component: string,
    private task = false,
  ) {}
  request(request: object, progress?: (value: number) => void): Promise<unknown> {
    const run = this.next.then(() => this.run(request, progress));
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
  private run(request: object, progress?: (value: number) => void) {
    if (this.retired) throw new Error(this.component + " service has retired");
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
              if (this.task) scene.set(node, "control", "STOP");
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
      this.cancel = () => done(new Error(this.component + " operation interrupted"));
      const timer = setTimeout(
        () => done(new Error(this.component + " operation timed out")),
        30000,
      );
      try {
        scene.batch(() => {
          scene.insert(scene.root, node);
          inserted = true;
          unsubscribe = scene.subscribe(node, "reply", (value) => {
            try {
              const answer = JSON.parse(String(value));
              if (answer.ok === true) done(undefined, answer.value);
              else if (progress && Number.isSafeInteger(answer.progress) && answer.progress >= 0)
                progress(answer.progress);
              else done(new Error(String(answer.error ?? this.component + " operation failed")));
            } catch (err) {
              done(err instanceof Error ? err : new Error(String(err)));
            }
          });
          scene.set(node, "request", JSON.stringify(request));
          if (this.task) scene.set(node, "control", "RUN");
        });
      } catch (err) {
        done(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}
