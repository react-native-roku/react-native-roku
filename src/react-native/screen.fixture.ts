/** Switch the mounted screen synchronously during input delivery. */
export class ScreenFixture {
  private listeners = new Set<() => void>();
  constructor(private path: string) {}
  getSnapshot = () => this.path;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  replace(path: string) {
    this.path = path;
    for (const listener of this.listeners) listener();
  }
  get listenerCount() {
    return this.listeners.size;
  }
}
