/** Generic object pool (TDD §15.4, §19). */
export class Pool<T> {
  private free: T[] = [];
  readonly active = new Set<T>();

  constructor(
    private create: () => T,
    private onAcquire: (t: T) => void = () => {},
    private onRelease: (t: T) => void = () => {},
  ) {}

  acquire(): T {
    const t = this.free.pop() ?? this.create();
    this.active.add(t);
    this.onAcquire(t);
    return t;
  }

  release(t: T): void {
    if (!this.active.delete(t)) return;
    this.onRelease(t);
    this.free.push(t);
  }

  releaseAll(): void {
    for (const t of [...this.active]) this.release(t);
  }

  all(): T[] {
    return [...this.free, ...this.active];
  }
}
