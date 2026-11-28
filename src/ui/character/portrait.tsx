/** The hero's bust from the paper doll (src/render/sprites `heroPortraitCanvas`), 48 px, framed. */
import { heroLook, heroPortraitCanvas } from '../../render/sprites';
import type { Hero } from '../../sim/types';
import { Icon } from '../base';

export function Portrait({ hero }: { hero: Hero }) {
  // cached per look key by the sprite module: cheap to ask on every render
  return <Icon source={heroPortraitCanvas(heroLook(hero), { size: 48, frame: true })} class="ds-portrait" testid="sheet-portrait" />;
}
