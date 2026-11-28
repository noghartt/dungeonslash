import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from './events';

type Events = { hit: { amount: number }; saved: void; log: string };

describe('event bus', () => {
  it('delivers payloads in subscription order and unsubscribes', () => {
    const bus = createEventBus<Events>();
    const seen: string[] = [];
    const offA = bus.on('hit', (e) => seen.push(`a${e.amount}`));
    bus.on('hit', (e) => seen.push(`b${e.amount}`));
    bus.emit('hit', { amount: 3 });
    offA();
    bus.emit('hit', { amount: 4 });
    expect(seen).toEqual(['a3', 'b3', 'b4']);
    expect(bus.count('hit')).toBe(1);
  });

  it('supports void payloads, once and onAny', () => {
    const bus = createEventBus<Events>();
    const saved = vi.fn();
    const any = vi.fn();
    bus.once('saved', saved);
    const offAny = bus.onAny(any);
    bus.emit('saved');
    bus.emit('saved');
    bus.emit('log', 'x');
    expect(saved).toHaveBeenCalledTimes(1);
    expect(any.mock.calls).toEqual([['saved', undefined], ['saved', undefined], ['log', 'x']]);
    offAny();
    bus.emit('log', 'y');
    expect(any).toHaveBeenCalledTimes(3);
  });

  it('a throwing handler does not stop the others', () => {
    const errors: unknown[] = [];
    const bus = createEventBus<Events>({ onError: (e, type) => errors.push([String(e), type]) });
    const after = vi.fn();
    bus.on('log', () => {
      throw new Error('boom');
    });
    bus.on('log', after);
    bus.emit('log', 'x');
    expect(after).toHaveBeenCalledWith('x');
    expect(errors).toEqual([['Error: boom', 'log']]);
  });

  it('handlers may unsubscribe or subscribe during an emit', () => {
    const bus = createEventBus<Events>();
    const seen: string[] = [];
    const offSelf = bus.on('log', () => {
      seen.push('self');
      offSelf();
      bus.on('log', () => seen.push('late'));
    });
    bus.on('log', () => seen.push('second'));
    bus.emit('log', '1');
    expect(seen).toEqual(['self', 'second']);
    bus.emit('log', '2');
    expect(seen).toEqual(['self', 'second', 'second', 'late']);
  });

  it('clear removes handlers', () => {
    const bus = createEventBus<Events>();
    bus.on('log', () => {});
    bus.on('saved', () => {});
    bus.onAny(() => {});
    expect(bus.count()).toBe(3);
    bus.clear('log');
    expect(bus.count()).toBe(2);
    bus.clear();
    expect(bus.count()).toBe(0);
  });
});
