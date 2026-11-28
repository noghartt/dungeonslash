/**
 * Colour roles of the art as master-palette hex (ART_DIRECTION §3), for theme.css to map `--ds-*` onto.
 * The icon art uses exactly these; if a theme variable disagrees, the art is the reference.
 */
import { RAMPS } from '../../render/pixel/palette';

const R = RAMPS;

export const SKIN_PALETTE = {
  text: { primary: R.bone[6], secondary: R.bone[4], disabled: R.stone[7], danger: R.blood[6], gold: R.gold[6] },
  rarity: { common: R.bone[5], magic: R.teal[6], rare: R.gold[6], cursed: R.violet[6], relic: R.rust[7] },
  damage: {
    physical: R.bone[7], bleed: R.blood[6], blight: R.sick[6], fire: R.gold[5], frost: R.teal[7], shock: R.steel[8],
    holy: R.gold[7], occult: R.violet[6], stress: R.violet[5], heal: R.sick[5], guard: R.steel[6], marked: R.blood[7],
  },
  /** Body diagram fills (mid tones); the diagram is engraved, these are its dominant colours. */
  part: { ok: R.bone[4], hurt: R.gold[4], critical: R.blood[4], deathsDoor: R.blood[5], mangled: R.blood[2], severed: R.stone[5], prosthetic: R.steel[5] },
  bar: { hp: R.blood[5], essence: R.teal[5], stress: R.violet[5], xp: R.gold[5], light: R.gold[6], atb: R.bone[5] },
  ui: { ink: R.stone[0], panel: R.stone[2], rim: R.steel[5], hoverLine: R.gold[3] },
} as const;
