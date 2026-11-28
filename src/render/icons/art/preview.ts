// Offline preview sheets (DOM-free): `contactSheet` of an art family, used by the gallery too.

import { ITEM_BASES } from '../../../data/ids';
import type { Rarity } from '../../../data/ids';
import { itemArt } from './items';
import { contactSheet } from './sheet';

export function itemsSheet(from = 0, to = 999, rarity: Rarity = 'common', twice = false) {
  return contactSheet(
    ITEM_BASES.slice(from, to).map((id) => ({ label: id.slice(0, 12), art: itemArt(id, rarity) })),
    { width: 640, cells: 1, twice },
  );
}

export function raritySheet(id = 'longsword') {
  return contactSheet(
    (['common', 'magic', 'rare', 'cursed', 'relic'] as Rarity[]).map((r) => ({ label: r, art: itemArt(id, r) })),
    { width: 640, cells: 1, twice: true },
  );
}

import { AFFLICTIONS, ATTRIBUTES, STATUSES, TRAUMAS, VIRTUES, WOUNDS } from '../../../data/ids';
import { attributeIconArt, mindIconArt, statusArt, uiIconArt, woundArt, SMALL_IDS, type UiName } from './small';

export function smallSheet() {
  const items = [
    ...STATUSES.map((id) => ({ label: id.slice(0, 6), art: statusArt(id) })),
    ...WOUNDS.map((id) => ({ label: id.slice(0, 6), art: woundArt(id) })),
    ...[...AFFLICTIONS, ...VIRTUES, ...TRAUMAS].map((id) => ({ label: id.slice(0, 6), art: mindIconArt(id) })),
    ...ATTRIBUTES.map((id) => ({ label: id, art: attributeIconArt(id) })),
    ...(Object.keys(SMALL_IDS.ui) as UiName[]).map((id) => ({ label: id.slice(0, 6), art: uiIconArt(id) })),
  ];
  return contactSheet(items, { width: 400, twice: true, gap: 4 });
}

import { HERO_SKILLS, SPELLS } from '../../../data/ids';
import { skillArt, spellArt } from './skills';

const ENEMY_SKILLS = ['enemy_aimed_shot','enemy_birth_brood','enemy_blood_bolt','enemy_blood_frenzy','enemy_blood_howl','enemy_bone_arrow','enemy_bone_cage','enemy_bone_mend','enemy_bridal_kiss','enemy_censer_swing','enemy_chain_drag','enemy_choir_dirge','enemy_claw_flurry','enemy_condemn','enemy_dark_bolt','enemy_draining_bite','enemy_executioner_chop','enemy_ghoul_bite','enemy_ghoul_claw','enemy_plague_breath','enemy_raise_dead','enemy_rusty_slash','enemy_sacrificial_knife','enemy_scourge','enemy_shield_wall','enemy_tentacle_lash','enemy_transfusion','enemy_veil_dance','tree_rite'];

export function skillsSheet() {
  return contactSheet(
    [...HERO_SKILLS.map((id) => ({ label: id.slice(0, 8), art: skillArt(id) })), ...SPELLS.map((id) => ({ label: id.slice(0, 8), art: spellArt(id) })), ...ENEMY_SKILLS.map((id) => ({ label: id.slice(6, 14), art: skillArt(id) }))],
    { width: 560, twice: true, gap: 4 },
  );
}

import { bodyArt, type BodyArtInput } from './body';
import { treeNodeArt } from './tree';
import { TREE_NODES } from '../../../data/tree';

export function bodySheet() {
  const base: BodyArtInput = { w: 48, h: 96, looks: { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' }, eyes: ['intact', 'intact'] };
  const variants: [string, Partial<BodyArtInput>][] = [
    ['healthy', {}],
    ['hurt', { looks: { head: 'hurt', torso: 'critical', armL: 'hurt', armR: 'ok', legL: 'mangled', legR: 'ok' }, eyes: ['injured', 'intact'] }],
    ['maimed', { looks: { head: 'critical', torso: 'hurt', armL: 'severed', armR: 'mangled', legL: 'ok', legR: 'severed' }, eyes: ['lost', 'intact'], deathsDoor: true }],
    ['prosth', { looks: { head: 'ok', torso: 'ok', armL: 'prosthetic', armR: 'prosthetic', legL: 'prosthetic', legR: 'prosthetic' }, prosthetics: { armL: 'clockwork_arm', armR: 'hook_hand', legL: 'iron_leg', legR: 'peg_leg', eyeL: 'eldritch_eye' }, eyes: ['intact', 'prosthetic'], wounds: [{ type: 'fracture', part: 'torso' }, { type: 'infection', part: 'armR' }, { type: 'concussion', part: 'head' }] }],
  ];
  const items = variants.flatMap(([label, v]) => [
    { label, art: bodyArt({ ...base, ...v }) },
  ]);
  const big = variants.map(([label, v]) => ({ label: label + ' L', art: bodyArt({ ...base, ...v, w: 96, h: 192 }) }));
  return contactSheet([...items, ...big], { width: 640, gap: 6 });
}

export function treeSheet() {
  const pickKinds = ['small', 'notable', 'start', 'keystone'] as const;
  const items: { label: string; art: ReturnType<typeof treeNodeArt> }[] = [];
  for (const kind of pickKinds) {
    const nodes = TREE_NODES.filter((n) => n.kind === kind);
    const list = kind === 'small' ? nodes.filter((n, i, arr) => arr.findIndex((m) => m.bonus.modifiers?.[0]?.target === n.bonus.modifiers?.[0]?.target) === i) : nodes;
    for (const n of list) for (const st of ['locked', 'available', 'allocated'] as const) {
      const size = kind === 'small' ? 12 : kind === 'keystone' ? 28 : 20;
      items.push({ label: st === 'locked' ? n.id.slice(0, 7) : '', art: treeNodeArt(n, st, size) });
    }
  }
  return contactSheet(items, { width: 640, gap: 3, twice: false });
}
