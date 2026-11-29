// Materials of the Crimson Cathedral cast: dark → light colour lists, hue-shifted (shadows lean violet / indigo,
// lights lean warm). Crimson budget (STYLE RULES v2 §3): cloth stays ≤ blood[4]; blood[5–7] is for blood, wounds
// and sacred light only. Near-white only on emissives and wet / metal glints.

import { c, type Mat } from './paint';

export const M = {
  /** crimson velvet / wool robes (cultists, priests) */
  crimson: [c('stone', 1), c('violet', 0), c('blood', 0), c('blood', 1), c('blood', 2), c('blood', 3), c('blood', 4)],
  /** soaked crimson: wetter, one step hotter in the light */
  soaked: [c('stone', 1), c('blood', 0), c('blood', 1), c('blood', 2), c('blood', 3), c('blood', 4), c('blood', 5)],
  /** black wool, hoods, leather masks */
  black: [c('stone', 0), c('stone', 1), c('stone', 2), c('violet', 0), c('stone', 3), c('stone', 4), c('stone', 5)],
  /** undyed sackcloth / hessian (flagellants) */
  sack: [c('stone', 1), c('stone', 3), c('rust', 1), c('rust', 2), c('rust', 3), c('bone', 2), c('bone', 3)],
  /** white linen / surplice / wedding silk, aged */
  linen: [c('stone', 2), c('stone', 4), c('stone', 6), c('stone', 8), c('bone', 4), c('bone', 5), c('bone', 6)],
  /** pale living skin */
  skin: [c('violet', 0), c('blood', 1), c('flesh', 0), c('flesh', 1), c('flesh', 2), c('flesh', 3), c('flesh', 4)],
  /** sun-starved, ruddy skin of the zealot / executioner (more blood in it) */
  ruddy: [c('violet', 0), c('blood', 1), c('flesh', 0), c('blood', 2), c('flesh', 1), c('flesh', 2), c('flesh', 3)],
  /** bloodless vampire skin: lavender grey */
  pallid: [c('stone', 1), c('violet', 1), c('stone', 4), c('stone', 5), c('stone', 7), c('stone', 8), c('bone', 5)],
  /** raw muscle / flayed meat */
  meat: [c('blood', 0), c('blood', 1), c('blood', 2), c('blood', 3), c('blood', 4), c('flesh', 2), c('flesh', 3)],
  /** wet fresh blood */
  blood: [c('blood', 1), c('blood', 2), c('blood', 3), c('blood', 4), c('blood', 5), c('blood', 6), c('blood', 7)],
  /** brown leather, wood */
  leather: [c('stone', 1), c('rust', 0), c('rust', 1), c('rust', 2), c('rust', 3), c('rust', 4), c('rust', 5)],
  /** dark oiled leather (executioner) */
  darkLeather: [c('stone', 0), c('stone', 1), c('rust', 0), c('rust', 1), c('stone', 4), c('rust', 2), c('rust', 3)],
  /** forged steel */
  steel: [c('stone', 1), c('steel', 1), c('steel', 2), c('steel', 3), c('steel', 4), c('steel', 5), c('steel', 6), c('steel', 7)],
  /** blackened iron (chains, nails, collars) */
  iron: [c('stone', 0), c('stone', 1), c('steel', 1), c('steel', 2), c('steel', 3), c('steel', 4), c('steel', 5)],
  /** tarnished gilt (non-emissive gold stays ≤ gold[4]) */
  gilt: [c('rust', 0), c('gold', 0), c('gold', 1), c('gold', 2), c('rust', 5), c('gold', 3), c('gold', 4)],
  /** bone, teeth, horn */
  bone: [c('rust', 1), c('bone', 0), c('bone', 1), c('bone', 2), c('bone', 3), c('bone', 4), c('bone', 5), c('bone', 6)],
  /** coarse dark fur (hounds, the Vicar-beast) */
  fur: [c('stone', 0), c('stone', 1), c('violet', 0), c('stone', 3), c('rust', 1), c('stone', 5), c('rust', 3)],
  /** pale mangy fur / grey hide */
  hide: [c('stone', 1), c('violet', 1), c('stone', 4), c('stone', 5), c('rust', 3), c('stone', 7), c('bone', 3)],
  /** white hair */
  hair: [c('stone', 2), c('stone', 4), c('stone', 6), c('stone', 7), c('stone', 8), c('bone', 4), c('bone', 5)],
  /** charred flesh / cloth */
  char: [c('stone', 0), c('stone', 1), c('stone', 2), c('stone', 3), c('rust', 1), c('stone', 4), c('stone', 5)],
  /** bruised, swollen lids */
  bruise: [c('blood', 0), c('violet', 1), c('violet', 2), c('violet', 3), c('blood', 3), c('violet', 4)],
  /** gut / intestine */
  gut: [c('blood', 1), c('blood', 2), c('flesh', 1), c('blood', 3), c('flesh', 2), c('flesh', 3), c('flesh', 4)],
} as const satisfies Record<string, Mat>;

export type MatName = keyof typeof M;

/** Common single colours. */
export const K = {
  ink: c('stone', 0),
  void: c('stone', 1),
  shadow: c('stone', 2),
  clot: c('blood', 1),
  dried: c('blood', 2),
  pool: c('blood', 3),
  blood: c('blood', 4),
  fresh: c('blood', 5),
  arterial: c('blood', 6),
  glint: c('blood', 7),
  boneTip: c('bone', 6),
  bone: c('bone', 5),
  marrow: c('bone', 4),
  fibre: c('flesh', 2),
  ember: c('gold', 6),
  emberHot: c('gold', 7),
  emberDim: c('gold', 4),
  eyeRed: c('blood', 7),
  eyeGold: c('gold', 6),
  halo: c('gold', 7),
} as const;
