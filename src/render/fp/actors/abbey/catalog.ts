// Catalog (group `abbey`) of the Drowned Abbey billboards: per creature its rank line-up, every pose clip, the
// body-state (gore) matrix at ranks 1 and 2, a combined-gore attack, dying → dead, gibs and the pitch-black read.

import { putBuffer } from '../../../pixel/canvas';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { FP_H, FP_W } from '../../types';
import { abbessBossFrame, abbeyBattleFrame } from './staged';
import type { FpBodyState } from '../look';
import { creatureEntries, HUMANOID_GORE, type CatalogSubject } from './catalog-kit';
import { ABBEY_ENEMY_IDS, fpActorClip, renderFpActor, renderFpGib, type AbbeyEnemyId } from './index';

const EEL_GORE: readonly (readonly [string, FpBodyState])[] = [
  ['decapitated', { parts: { head: 'severed' }, bleed: true }],
  ['maw torn', { parts: { maw: 'mangled' }, jaw: true, bleed: true }],
  ['eye L gouged', { eyes: { eyeL: 'lost' }, bleed: true }],
  ['eyes injured', { eyes: { eyeL: 'injured', eyeR: 'injured' } }],
  ['gutted', { parts: { torso: 'mangled' }, bleed: true, hpFrac: 0.25 }],
  ['tail severed', { parts: { tail: 'severed' }, bleed: true }],
  ['feelers cut', { parts: { tentacle: 'severed' }, bleed: true }],
  ['charred', { burn: 1, hpFrac: 0.3 }],
  ['slashed hp 40%', { hpFrac: 0.4 }],
  ['tail + eye + maw', { parts: { tail: 'severed', maw: 'mangled' }, eyes: { eyeR: 'lost' }, bleed: true, hpFrac: 0.3 }],
];

const ABBESS_GORE: readonly (readonly [string, FpBodyState])[] = [
  ['arm R severed', { parts: { armR: 'severed' }, bleed: true }],
  ['arm L severed', { parts: { armL: 'severed' }, bleed: true }],
  ['arm R mangled', { parts: { armR: 'mangled' } }],
  ['decapitated', { parts: { head: 'severed' }, bleed: true }],
  ['eye R gouged', { eyes: { eyeR: 'lost' }, bleed: true }],
  ['jaw torn', { jaw: true, bleed: true }],
  ['chest ripped', { parts: { torso: 'mangled' }, bleed: true, hpFrac: 0.25 }],
  ['pearl cracked', { parts: { core: 'mangled' }, hpFrac: 0.4 }],
  ['tentacles cut', { parts: { tentacle: 'severed' }, bleed: true }],
  ['charred', { burn: 1, hpFrac: 0.3 }],
  ['slashed hp 40%', { hpFrac: 0.4 }],
  ['one arm + eye + pearl', { parts: { armL: 'severed', core: 'mangled' }, eyes: { eyeL: 'lost' }, bleed: true, hpFrac: 0.3 }],
];

const NOTES: Record<AbbeyEnemyId, string> = {
  drowned_monk: 'bloated drowned monk, bell flail, bleeds brine',
  fishman: 'deep-one, barbed trident thrust at the camera',
  eel_horror: 'lamprey-eel rising from flood water; parts head, torso, tail, maw, tentacle',
  abyssal_priest: 'caster: anchor-crozier with an emissive lure',
  tidebound_abbess: 'boss, size 2 (rank 1 authored for distance 2.0); parts head, torso, arms, tentacle, core',
};

function subject(id: AbbeyEnemyId): CatalogSubject {
  const humanoid = id === 'drowned_monk' || id === 'fishman' || id === 'abyssal_priest';
  return {
    id,
    group: 'abbey',
    render: (o) => renderFpActor(id, o),
    clip: (pose) => fpActorClip(id, pose),
    gib: (part, rank, rot) => renderFpGib(id, part, rank, rot),
    gibs: id === 'eel_horror' ? ['head', 'torso', 'tentacle'] : ['head', 'armR', 'legR'],
    gore: id === 'eel_horror' ? EEL_GORE : id === 'tidebound_abbess' ? ABBESS_GORE : humanoid ? HUMANOID_GORE : HUMANOID_GORE,
    note: NOTES[id],
  };
}

const staged: GalleryEntry[] = [
  ...([100, 10] as const).map((light) => ({
    id: `abbey_battle_light${light}`,
    group: 'abbey',
    w: FP_W,
    h: FP_H,
    scale: 2,
    animated: true,
    label: `drowned-abbey combat room (@env stagePlace) lit by the fp renderer at light ${light}: fishman thrusting (rank 1), one-armed bleeding monk (2), priest casting (3), eel (4)`,
    draw: (ctx: CanvasRenderingContext2D, tMs: number) => putBuffer(ctx, abbeyBattleFrame(light, tMs)),
  })),
  {
    id: 'abbey_boss_light60',
    group: 'abbey',
    w: FP_W,
    h: FP_H,
    scale: 2,
    animated: true,
    label: 'the Tidebound Abbess (size 2, distance 2.0) in the drowned-abbey boss room at light 60, swinging her anchor',
    draw: (ctx: CanvasRenderingContext2D, tMs: number) => putBuffer(ctx, abbessBossFrame(60, tMs)),
  },
];

export const fpCatalogEntries: GalleryEntry[] = [...staged, ...ABBEY_ENEMY_IDS.flatMap((id) => creatureEntries(subject(id)))];
