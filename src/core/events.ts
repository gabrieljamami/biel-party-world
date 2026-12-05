/** Small typed emitter (TDD §5.4). */
export class Emitter<M extends object> {
  private map = new Map<keyof M, Set<(p: never) => void>>();

  on<K extends keyof M>(k: K, fn: (payload: M[K]) => void): () => void {
    let s = this.map.get(k);
    if (!s) {
      s = new Set();
      this.map.set(k, s);
    }
    s.add(fn as (p: never) => void);
    return () => s!.delete(fn as (p: never) => void);
  }

  emit<K extends keyof M>(k: K, payload: M[K]): void {
    this.map.get(k)?.forEach((fn) => (fn as (p: M[K]) => void)(payload));
  }

  clear(): void {
    this.map.clear();
  }
}
