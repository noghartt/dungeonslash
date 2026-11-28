/**
 * Typed event bus. `E` maps event names to payload types:
 *
 *   type AppEvents = { navigate: { screen: ScreenId }; saved: void };
 *   const bus = createEventBus<AppEvents>();
 *   const off = bus.on('navigate', (e) => …);   bus.emit('navigate', { screen: 'village' });   off();
 *
 * Handlers run synchronously in subscription order. A handler that throws does not stop the others; the error
 * goes to `onError` (default: rethrown asynchronously so it still reaches the console / error hooks).
 */

type Handler<P> = (payload: P) => void;

/** `emit('saved')` for void payloads, `emit('navigate', payload)` otherwise. */
type EmitArgs<P> = [P] extends [void] ? [] : [payload: P];

export interface EventBus<E extends Record<string, unknown>> {
  /** Subscribe; returns the unsubscribe function. */
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void;
  /** Subscribe for one emission. */
  once<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void;
  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void;
  emit<K extends keyof E>(type: K, ...args: EmitArgs<E[K]>): void;
  /** Subscribe to everything (logging, debug overlays). */
  onAny(handler: (type: keyof E, payload: E[keyof E]) => void): () => void;
  /** Number of handlers of a type (or of all types). */
  count(type?: keyof E): number;
  /** Remove all handlers of a type, or all handlers. */
  clear(type?: keyof E): void;
}

export interface EventBusOptions {
  onError?: (error: unknown, type: string) => void;
}

export function createEventBus<E extends Record<string, unknown>>(options: EventBusOptions = {}): EventBus<E> {
  const handlers = new Map<keyof E, Handler<never>[]>();
  let anyHandlers: ((type: keyof E, payload: E[keyof E]) => void)[] = [];

  const report =
    options.onError ??
    ((error: unknown): void => {
      setTimeout(() => {
        throw error;
      }, 0);
    });

  const off = <K extends keyof E>(type: K, handler: Handler<E[K]>): void => {
    const list = handlers.get(type);
    if (!list) return;
    // copy-on-write so an emit in progress keeps iterating its own snapshot
    const next = list.filter((h) => h !== (handler as Handler<never>));
    if (next.length) handlers.set(type, next);
    else handlers.delete(type);
  };

  const on = <K extends keyof E>(type: K, handler: Handler<E[K]>): (() => void) => {
    handlers.set(type, [...(handlers.get(type) ?? []), handler as Handler<never>]);
    return () => off(type, handler);
  };

  return {
    on,
    off,
    once(type, handler) {
      const wrapped: typeof handler = (payload) => {
        off(type, wrapped);
        handler(payload);
      };
      return on(type, wrapped);
    },
    emit(type, ...args) {
      const payload = args[0] as E[typeof type];
      for (const handler of handlers.get(type) ?? []) {
        try {
          (handler as Handler<E[typeof type]>)(payload);
        } catch (error) {
          report(error, String(type));
        }
      }
      for (const handler of anyHandlers) {
        try {
          handler(type, payload);
        } catch (error) {
          report(error, String(type));
        }
      }
    },
    onAny(handler) {
      anyHandlers = [...anyHandlers, handler];
      return () => {
        anyHandlers = anyHandlers.filter((h) => h !== handler);
      };
    },
    count(type) {
      if (type !== undefined) return handlers.get(type)?.length ?? 0;
      let n = anyHandlers.length;
      for (const list of handlers.values()) n += list.length;
      return n;
    },
    clear(type) {
      if (type !== undefined) handlers.delete(type);
      else {
        handlers.clear();
        anyHandlers = [];
      }
    },
  };
}
