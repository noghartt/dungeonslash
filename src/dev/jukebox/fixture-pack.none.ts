// The deploy build's stand-in for `fixture-pack.ts` (vite.config.ts aliases it under `DS_DEPLOY=1`): no fixture.
import type { AudioPack } from '../../audio/pack';

export function fixturePack(): AudioPack | undefined {
  return undefined;
}
