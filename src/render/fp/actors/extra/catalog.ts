// Catalog (group `extras`) of the creatures outside the biome tables: the treasure mimic and the summoned bone
// thrall (drawn from behind: it stands between the hero and the enemies; one sheet also shows it facing front).

import type { GalleryEntry } from '../../../pixel/gallery-types';
import type { FpBodyState } from '../look';
import { creatureEntries, HUMANOID_GORE, lineupEntry, type CatalogSubject } from '../abbey/catalog-kit';
import { fpActorClip, renderFpActor, renderFpGib, type ExtraCreatureFpId } from './index';

const MIMIC_GORE: readonly (readonly [string, FpBodyState])[] = [
  ['lid smashed', { parts: { mass: 'mangled' }, bleed: true, hpFrac: 0.5 }],
  ['tongue torn', { parts: { core: 'mangled' }, bleed: true, hpFrac: 0.5 }],
  ['eye L gouged', { eyes: { eyeL: 'lost' }, bleed: true }],
  ['eye R injured', { eyes: { eyeR: 'injured' } }],
  ['charred', { burn: 1, hpFrac: 0.3 }],
  ['slashed hp 30%', { hpFrac: 0.3 }],
  ['smashed + tongue + eye', { parts: { mass: 'mangled', core: 'mangled' }, eyes: { eyeR: 'lost' }, bleed: true, hpFrac: 0.2 }],
];

function subject(id: ExtraCreatureFpId, form?: string): CatalogSubject {
  return {
    id: form ? `${id}_${form}` : id,
    group: 'extras',
    render: (o) => renderFpActor(id, { ...o, form: form ?? o.form }),
    clip: (pose) => fpActorClip(id, pose),
    gib: (part, rank, rot) => renderFpGib(id, part, rank, rot),
    gibs: id === 'mimic' ? ['core', 'mass'] : ['head', 'armR', 'legR'],
    // the open mimic shows its eyes and tongue: the gore matrix is drawn mid-chomp
    gore: id === 'mimic' ? MIMIC_GORE : HUMANOID_GORE,
    note: id === 'mimic' ? 'amorphous: core = gullet, mass = lid and planks' : 'summon on the hero side, seen from behind (form "front" faces the camera)',
    form,
    gorePose: id === 'mimic' ? 'cast' : undefined,
    goreT: id === 'mimic' ? 400 : undefined,
  };
}

const thrallFront = subject('summoned_bone_thrall', 'front');

export const fpCatalogEntries: GalleryEntry[] = [
  ...creatureEntries(subject('mimic')),
  ...creatureEntries(subject('summoned_bone_thrall')),
  lineupEntry(thrallFront, 'idle', 'idle', undefined, 'facing the camera (form "front")'),
];
