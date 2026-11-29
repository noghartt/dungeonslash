// The blacksmith's secondary construction, painted in object space before rarity and damage.
// Coordinates are 24 px inventory cells, not the inspect projection; details have to cluster
// around actual fittings. Each family has a different centreline / guard and blade length.
import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, ramp, rampOf } from '../../pixel/palette';
import { M, orb, polyD } from '../../icons/art/kit';
import { skull5 } from '../../icons/art/parts';
const { steel: s, gold: a, rust: r, blood: b, bone: n, night: k } = PAL;
type Mount = readonly [centre: number, start: number, end: number];
const handles: Record<string, Mount> = {
  rusted_shortsword: [12, 49, 60],
  longsword: [12, 70, 84],
  stiletto: [12, 32, 39],
  serrated_cleaver: [12, 47, 61],
  bastard_sword: [11, 85, 106],
  zweihander: [23, 91, 106],
  ritual_dagger: [11, 30, 40],
  hatchet: [12, 32, 42],
  mace: [12, 57, 65],
  morning_star: [23, 49, 65],
  warhammer: [24, 92, 111],
  spear: [11, 71, 85],
  halberd: [27, 115, 130],
  war_scythe: [34, 94, 112],
  bearded_axe: [28, 50, 64],
  executioner_axe: [31, 68, 86],
  gravedigger_shovel: [12, 43, 60],
};
const swords: Record<string, readonly [half: number, guard: number, pommel: number]> = {
  rusted_shortsword: [3, 46, 65],
  longsword: [3, 66, 88],
  stiletto: [1, 29, 43],
  serrated_cleaver: [5, 44, 65],
  zweihander: [5, 86, 112],
  bastard_sword: [3, 82, 112],
};
/** Lit side + recessed heel of a gilt bolt with a diagonal screwdriver slot. */
function bolt(g: PixelBuffer, x: number, y: number) {
  g.set(x, y, s[7]!);
  g.set(x + 1, y, s[3]!);
  g.set(x, y + 1, r[3]!);
}
function bindings(g: PixelBuffer, c: number, from: number, to: number, wire: boolean) {
  for (let y = from; y <= to; y++) {
    for (let x = -2; x <= 2; x++) {
      const band = (x + y - from + 2) % 5,
        back = (to - y + x + 2) % 5;
      g.set(
        c + x,
        y,
        band === 0
          ? r[1]!
          : band === 1
            ? wire
              ? a[x < 0 ? 4 : 2]!
              : r[x < 0 ? 6 : 4]!
            : back === 0
              ? r[2]!
              : r[x < 0 ? 4 : 3]!,
      );
    }
  }
  for (const y of [from - 1, to + 1]) {
    g.hline(c - 2, c + 2, y, a[2]!);
    g.hline(c - 2, c - 1, y, a[4]!);
  }
}
/** Cross-section specific light: narrow cutting plane and a blue, darker body. The
 * bright band runs obliquely across both faces but breaks at the ridge. */
function bladePlanes(g: PixelBuffer, c: number, hw: number, guard: number, id: string) {
  const end = id === 'zweihander' ? 70 : guard - 3;
  for (let y = 5; y < end; y++)
    for (let x = c - hw - 2; x <= c + hw + 2; x++) {
      const ref = rampOf(g.get(x, y));
      if (ref?.ramp !== 'steel') continue;
      const u = x - c,
        light = (y + x * 2) % 42;
      if (u < 0 && ref.index > 4) {
        g.set(x, y, ramp('steel', u <= -hw ? (light < 19 ? 7 : 6) : light < 10 ? 6 : 4));
      } else if (u === 0 && hw > 1 && y > 10 && y < end - 5) g.set(x, y, light < 8 ? s[5]! : s[3]!);
      else if (u > 0 && ref.index > 2) g.set(x, y, light < 6 ? k[5]! : k[3]!);
    }
}
export function smithDetails(g: PixelBuffer, id: string, relic?: string): void {
  const mount = handles[id];
  if (!mount) return;
  const [cx, from, to] = mount,
    c = cx - (relic && ['longsword', 'rusted_shortsword', 'stiletto', 'serrated_cleaver', 'mace'].includes(id) ? 1 : 0);
  if (!['the_vael_scourge', 'sister_marrows_letter_opener'].includes(relic ?? ''))
    bindings(g, c, from, to, id === 'zweihander' || id === 'bastard_sword');
  const blade = swords[id];
  if (blade) {
    const [hw, guard, pommel] = blade;
    if (!relic) bladePlanes(g, c, hw, guard, id);
    // Downturned snake-head quillons on the court blades, plain ferrules on the work knives.
    if (['longsword', 'bastard_sword', 'zweihander'].includes(id)) {
      for (const dir of [-1, 1]) {
        const cap = id === 'zweihander' ? 17 : 7;
        const y = guard + 1;
        g.line(c + dir * 3, y, c + dir * cap, y + 2, s[2]!);
        g.line(c + dir * 3, y - 1, c + dir * cap, y + 1, s[6]!);
        g.line(c + dir * cap, y + 1, c + dir * (cap + 2), y - 2, s[4]!);
        g.set(c + dir * (cap + 2), y - 3, a[4]!);
      }
      orb(g, c, guard, 3, 3, M.brass);
      g.fillPolygon(
        [
          [c, guard - 2],
          [c + 2, guard],
          [c, guard + 2],
          [c - 2, guard],
        ],
        relic ? b[3]! : s[3]!,
      );
      g.set(c - 1, guard - 1, relic ? b[6]! : s[6]!);
      g.strokeEllipse(c - 3, pommel - 3, 7, 7, s[4]!);
      g.line(c - 1, pommel - 2, c + 1, pommel, s[6]!);
      g.set(c, pommel + 1, s[2]!);
    } else if (id === 'serrated_cleaver') {
      g.fillCircle(14, 9, 2, s[3]!);
      g.fillCircle(14, 9, 1, INK);
      g.set(14, 11, s[7]!);
      for (const y of [17, 25, 34]) {
        g.set(17, y, b[2]!);
        g.set(16, y + 1, b[4]!);
      }
      bolt(g, c - 1, guard);
      g.hline(c - 2, c + 2, pommel, s[4]!);
    } else if (id === 'rusted_shortsword') {
      g.line(9, guard - 8, 10, guard - 3, r[3]!);
      g.line(10, guard - 5, 12, guard - 1, r[4]!);
      bolt(g, c - 4, guard);
      g.set(c, pommel, n[3]!);
    } else {
      g.strokeEllipse(c - 3, guard - 2, 7, 6, s[4]!);
      g.set(c - 2, guard - 2, s[7]!);
    }
    return;
  }
  switch (id) {
    case 'morning_star':
    case 'mace': {
      const mid = id === 'mace' ? 12 : 23;
      for (let i = -1; i <= 1; i++) {
        const x = mid + i * 4;
        g.line(x - 1, 8, x, 4, s[i < 1 ? 7 : 4]!);
        g.line(x, 8, x, 14, k[2]!);
        g.set(x - 1, 16, s[4]!);
      }
      g.hline(mid - 2, mid + 2, 22, a[3]!);
      break;
    }
    case 'warhammer':
      g.strokeRect(9, 14, 12, 10, s[2]!);
      bolt(g, 10, 15);
      bolt(g, 17, 20);
      g.line(12, 20, 16, 16, s[5]!);
      g.line(13, 21, 17, 17, s[3]!);
      break;
    case 'bearded_axe':
    case 'executioner_axe':
    case 'halberd': {
      // Incised burial chapel, profile left: narrow lancet arches are chasing, not holes.
      const yy = id === 'halberd' ? 23 : 11;
      for (let j = 0; j < 2; j++) {
        const x = 11 + j * 6;
        g.line(x, yy + 9, x, yy + 3, s[3]!);
        g.line(x, yy + 3, x + 2, yy, s[6]!);
        g.line(x + 2, yy, x + 4, yy + 3, s[4]!);
        g.vline(x + 4, yy + 3, yy + 9, s[3]!);
        g.set(x + 1, yy + 7, a[3]!);
      }
      if (id === 'executioner_axe') {
        skull5(g, 23, 28, 5);
        g.set(25, 34, b[4]!);
      }
      for (const y of [43, 47]) {
        g.hline(c - 2, c + 2, y, s[2]!);
        g.set(c - 2, y, s[5]!);
      }
      break;
    }
    case 'hatchet':
      bolt(g, 12, 9);
      g.line(5, 10, 4, 15, s[7]!);
      g.set(5, 16, b[4]!);
      break;
    case 'spear':
      for (let j = 0; j < 3; j++) {
        g.line(10, 10 + j * 4, 8, 12 + j * 4, s[5]!);
        g.set(13, 13 + j * 4, k[3]!);
      }
      break;
    case 'war_scythe':
      g.line(23, 8, 31, 6, s[6]!);
      bolt(g, 33, 8);
      g.line(29, 11, 29, 18, r[3]!);
      break;
    case 'gravedigger_shovel': {
      // The Due is carried spade-up, with a tally and skull in the bowl, unlike the base icon.
      if (relic) { g.line(6,14,6,21,s[5]!); g.line(16,21,17,14,s[3]!); break; }
      for (let j = 0; j < 3; j++) {
        const x = 6 + j * 5;
        g.line(x, 87, x + 1, 99 + j * 2, s[4]!);
        g.line(x + 1, 89, x + 2, 97, s[2]!);
      }
      break;
    }
  }
  if (id === 'halberd' || id === 'war_scythe') {
    const y0 = id === 'halberd' ? 58 : 20;
    for (let y = y0; y < from - 11; y++) {
      if (rampOf(g.get(c, y))?.ramp !== 'rust') continue;
      g.set(c - 1, y, r[y % 29 < 3 ? 5 : 4]!);
      g.set(c, y, r[y % 29 > 2 && y % 29 < 7 ? 2 : 3]!);
    }
    // An elongated knot and the scar of a snapped twig on the ash snath.
    g.strokeEllipse(c - 2, y0 + 9, 4, 7, r[2]!);
    g.set(c - 1, y0 + 10, r[5]!);
  }
  // Riveted leather keeper above long grips, slit knot and short dangling thong.
  if (g.h > 65 && id !== 'gravedigger_shovel') {
    const y = from - 8;
    g.fillRect(c - 2, y, 5, 3, r[2]!);
    bolt(g, c - 1, y);
    g.line(c + 2, y + 1, c + 4, y + 4, r[4]!);
    g.line(c + 4, y + 4, c + 3, y + 9, r[3]!);
  }
}
