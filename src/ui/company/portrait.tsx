/** A hireling's face: the bust of the class in its kit, as wounded as the hireling is (render/scenes/fp/company). */
import { hirelingPortrait } from '../../render/scenes/fp/company';
import type { PortraitSize } from '../../render/sprites';
import { Icon } from '../base';
import type { HirelingCard } from './model';

export function HirelingPortrait({ card, size = 32, frame = false, class: cls }: { card: Pick<HirelingCard, 'classId' | 'parts' | 'bloodied' | 'stress'>; size?: PortraitSize; frame?: boolean; class?: string }) {
  const canvas = hirelingPortrait(card.classId, { parts: card.parts, bloodied: card.bloodied, broken: card.stress >= 100 }, size, frame);
  return <Icon source={canvas} class={`co-portrait ${cls ?? ''}`} />;
}
