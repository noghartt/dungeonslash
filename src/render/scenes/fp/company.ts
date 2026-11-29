/**
 * Adapter: what a hireling looks like (post-MVP hirelings, ADR 0030).
 *
 * No art of its own: a hireling is drawn by the hero's paper doll and portrait art (src/render/sprites/hero) wearing
 * the class's fixed kit — a sallet and mail, a leather hood, a beaked mask — so the four classes read apart at 16 px
 * and nothing new has to be painted. The first-person battle shows the company as plates (render/scenes/battle
 * `layout.ts`), so this is all the art a hireling needs: a face chip, a bust, a portrait.
 *
 * Pure: the same class and body give the same look; canvases are cached by the sprite layer per look.
 */
import type { BodyPartId, EquipSlot, HirelingClassId, ItemBaseId, OriginId } from '../../../data/ids';
import { BODY_PARTS } from '../../../data/ids';
import { getHirelingClass } from '../../../data/hirelings';
import { getItemBase } from '../../../data/items';
import type { PartCondition } from '../../../sim/types';
import { bufferToCanvas } from '../../pixel/canvas';
import { createHeroActor, heroPortraitCanvas, type PortraitSize } from '../../sprites';
import type { HeroLook, PartVisual } from '../../sprites/types';

/** Whose face the class borrows (hair, skin, the origin's own headwear when the kit has none). */
const FACE: Record<HirelingClassId, OriginId> = {
  sellsword: 'templar',
  marksman: 'hunter',
  flagellant: 'gravedigger',
  plague_doctor: 'occultist',
};

export interface CompanyBody {
  /** part conditions by body part (missing: whole) */
  parts?: Partial<Record<BodyPartId, PartCondition>>;
  /** 0..1 how bloodied (1 − HP share) */
  bloodied?: number;
  /** the nerve is gone */
  broken?: boolean;
}

/** The look of a hireling of a class with the body it has now. */
export function hirelingLook(classId: HirelingClassId, body: CompanyBody = {}): HeroLook {
  const def = getHirelingClass(classId);
  const equipment: HeroLook['equipment'] = {};
  for (const baseId of def.kit) {
    const slots = getItemBase(baseId as ItemBaseId).slots ?? [];
    const slot = slots.find((s: EquipSlot) => !equipment[s]);
    if (slot) equipment[slot] = { baseId, rarity: 'common' };
  }
  const parts = {} as Record<BodyPartId, PartVisual>;
  for (const p of BODY_PARTS) parts[p] = body.parts?.[p] ?? 'ok';
  return {
    origin: FACE[classId],
    equipment,
    beltLantern: false,
    parts,
    prosthetics: {},
    eyes: { eyeL: 'intact', eyeR: 'intact' },
    condition: { bloodied: Math.max(0, Math.min(1, body.bloodied ?? 0)), deathsDoor: false, mind: body.broken ? 'afflicted' : 'steady' },
  };
}

/** A framed bust for panels and lists (32, 48 or 64 px). */
export function hirelingPortrait(classId: HirelingClassId, body: CompanyBody = {}, size: PortraitSize = 32, frame = false): HTMLCanvasElement {
  return heroPortraitCanvas(hirelingLook(classId, body), { size, frame });
}

const chips = new Map<string, { face: HTMLCanvasElement; bust: HTMLCanvasElement }>();

/** The 16 px face chip (turn-order strip, plates) and the 24 px bust of a class, cropped from its paper doll. */
export function hirelingFaces(classId: HirelingClassId): { face: HTMLCanvasElement; bust: HTMLCanvasElement } {
  let made = chips.get(classId);
  if (!made) {
    const sprite = createHeroActor(hirelingLook(classId));
    const f = sprite.frame();
    const head = sprite.attach('head') ?? [0, -sprite.height + 8];
    const crop = (size: number, drop: number): HTMLCanvasElement => {
      const cx = Math.round(f.anchor[0] + head[0]);
      const cy = Math.round(f.anchor[1] + head[1]) + drop;
      return bufferToCanvas(f.buf.crop(cx - size / 2, cy - size / 2, size, size));
    };
    made = { face: crop(16, 0), bust: crop(24, 3) };
    chips.set(classId, made);
  }
  return made;
}
