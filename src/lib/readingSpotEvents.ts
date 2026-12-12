type Listener = () => void;

const listeners = new Set<Listener>();

export function notifyReadingSpotChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // A stale screen must never break position saving.
    }
  }
}

export function subscribeReadingSpotChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
