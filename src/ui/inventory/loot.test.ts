import { describe, expect, it } from 'vitest';
import { gameStore } from '../../app/store';
import { enterRoom, villageKit } from '../../sim/inventory/testkit';
import { takeAllFrom } from './panel';

describe('Take all', () => {
  it('takes every item that fits, leaving behind only what does not (a big first item does not stop the rest)', () => {
    // no backpack, no belt: only the four 1×1 pockets (and the pouch) take anything
    const kit = villageKit(3, { bare: true });
    kit.wear('pouch', 'reliquary_pouch');
    const run = enterRoom(kit.state);
    const loot = run.room!.loot!;
    const candelabra = kit.put(loot, kit.make('candelabra'), 0, 0); // 2×3: fits nowhere on this hero
    const ruby = kit.put(loot, kit.make('ruby'), 3, 0);
    const ring = kit.put(loot, kit.make('silver_ring'), 4, 0);
    gameStore.set(kit.state);

    const res = takeAllFrom('loot');

    expect(res).toEqual({ took: 2, left: 1 });
    const after = gameStore.get();
    const left = after.run!.room!.loot!.items.map((p) => p.item.id);
    expect(left).toEqual([candelabra.id]);
    const carried = JSON.stringify(after.hero);
    expect(carried).toContain(ruby.id);
    expect(carried).toContain(ring.id);
  });
});
