/** The hero's bust from the paper doll (src/render/sprites `heroPortraitCanvas`), 48 px, framed. */
import { heroLook, heroPortraitCanvas } from '../../render/sprites';
import type { Hero } from '../../sim/types';
import { Icon, useIconsVersion } from '../base';

export function Portrait({ hero }: { hero: Hero }) {
  // cached per look key by the sprite module: cheap to ask on every render; the frame is the art set's (assets v2),
  // so the portrait is asked for again when the art changes
  useIconsVersion();
  return <Icon source={heroPortraitCanvas(heroLook(hero), { size: 48, frame: true })} class="ds-portrait" testid="sheet-portrait" />;
}
