/** Minimal observable state container for framework-independent sessions. */
export class ObservableState<T extends object> {
  private readonly listeners = new Set<() => void>();

  constructor(private state: T) {}

  getSnapshot = (): T => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  patch(partial: Partial<T>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) listener();
  }
}
