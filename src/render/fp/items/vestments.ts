import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, ramp, rampOf, type RampName } from '../../pixel/palette';
import { M, orb, polyD } from '../../icons/art/kit';
const { gold: a, bone: b, steel: s, rust: r, blood: d, night: k } = PAL;
/** Raised tubular silver braid with a single catch of light, and its stitched shadow. */
function piping(g: PixelBuffer, points: readonly (readonly [number, number])[], material: RampName) {
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]!,
      [xx, yy] = points[i]!;
    g.line(x + 1, y + 1, xx + 1, yy + 1, ramp(material, 1));
    g.line(x, y, xx, yy, ramp(material, 4));
  }
}
function lace(g: PixelBuffer, x: number, y: number, len: number, rung: number) {
  for (let i = 0; i < len; i += rung) {
    g.line(x, y + i, x + 3, y + i + 2, b[3]!);
    g.line(x + 3, y + i, x, y + i + 2, r[4]!);
    g.set(x - 1, y + i, r[2]!);
  }
}
function buckle(g: PixelBuffer, x: number, y: number) {
  g.fillRect(x - 1, y, 5, 4, r[1]!);
  g.strokeRect(x - 1, y, 5, 4, a[3]!);
  g.hline(x - 1, x + 2, y, a[4]!);
  g.set(x + 1, y + 1, s[6]!);
}
/** Tailored panels, pulled folds, reinforced seams and flutes. Cloth has large planar
 * changes first, then a short edge/fray or a line of pick-stitches along the load points. */
export function vestments(g: PixelBuffer, id: string) {
  const layer = new PixelBuffer(g.w, g.h);
  const c = g.w >> 1;
  switch (id) {
    case 'tattered_robe':
    case 'hunter_coat':
    case 'leather_jerkin':
    case 'occult_vestments': {
      const color: RampName = id === 'occult_vestments' ? 'violet' : id === 'tattered_robe' ? 'stone' : 'rust';
      const mid = id === 'leather_jerkin' ? 36 : 43;
      // Folds open out from the waist fastenings. Each fold has its own low edge and peak.
      for (const dir of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const x = c + dir * (4 + i * 4);
          const y = mid + 1 + (i % 2) * 3;
          const bottom = g.h - 5 - (i % 2) * 3;
          layer.fillPolygon(
            [
              [x, y],
              [x + dir * (1 + i), bottom],
              [x + dir * (5 + i), bottom - 1],
            ],
            ramp(color, dir < 0 ? 3 : 2),
          );
          layer.line(x + dir, y + 6, x + dir * (2 + i), bottom - 1, ramp(color, dir < 0 ? 4 : 3));
          layer.line(x + dir * (1 + i), bottom - 3, x + dir * (3 + i), bottom - 3, ramp(color, 2));
        }
      for (const dir of [-1, 1]) {
        const outer = c + dir * 16;
        piping(
          layer,
          [
            [c + dir * 7, 9],
            [c + dir * 10, 16],
            [c + dir * 7, 18],
            [c + dir * 10, 21],
            [c + dir * 3, 31],
          ],
          color,
        );
        // Three overlapping darts in the sleeve radiating from the elbow.
        for (let j = 0; j < 3; j++)
          layer.line(outer - dir * 3, 22 + j * 3, outer + dir * 2, 19 + j * 4, ramp(color, 3 + (j % 2)));
        for (let j = 0; j < 4; j++) layer.set(c + dir * (5 + j), 27 - j * 2, ramp(color, 5));
      }
      if (id === 'tattered_robe') {
        piping(
          layer,
          [
            [14, 11],
            [21, 23],
            [33, 15],
          ],
          'bone',
        );
        layer.fillEllipse(19, 22, 5, 5, b[4]!);
        layer.set(21, 23, INK);
      } else if (id === 'leather_jerkin') {
        lace(layer, c - 2, 15, 20, 4);
        layer.line(c - 5, mid, c + 3, mid + 1, r[2]!);
      } else if (id === 'hunter_coat') {
        piping(
          layer,
          [
            [8, 23],
            [14, 25],
            [22, 21],
          ],
          'rust',
        );
        piping(
          layer,
          [
            [26, 21],
            [35, 25],
            [40, 23],
          ],
          'rust',
        );
        // Buckled baldric diagonally across the breast rather than down its centre.
        layer.line(11, 14, 30, 39, r[1]!);
        layer.line(12, 14, 31, 39, r[4]!);
        buckle(layer, 21, 27);
        buckle(layer, c - 1, mid);
      } else {
        for (let y = 34; y < g.h - 6; y += 7) {
          layer.set(c - 5, y, a[4]!);
          layer.set(c + 5, y + 1, a[3]!);
        }
      }
      break;
    }
    case 'leather_hood': {
      piping(
        layer,
        [
          [11, 29],
          [14, 14],
          [22, 7],
          [21, 10],
          [17, 14],
          [14, 26],
        ],
        'rust',
      );
      piping(
        layer,
        [
          [22, 31],
          [15, 34],
          [8, 36],
        ],
        'rust',
      );
      piping(
        layer,
        [
          [11, 37],
          [24, 40],
          [38, 35],
        ],
        'rust',
      );
      layer.line(26, 35, 29, 36, r[3]!);
      break;
    }
    case 'iron_sallet': {
      piping(
        layer,
        [
          [9, 21],
          [18, 18],
          [32, 17],
          [38, 18],
        ],
        'steel',
      );
      layer.line(13, 27, 29, 25, s[2]!);
      for (const x of [13, 19, 25, 30]) layer.set(x, 18 - Math.floor((x - 13) / 10), s[7]!);
      layer.line(32, 8, 38, 15, k[6]!);
      layer.line(13, 37, 26, 36, s[4]!);
      break;
    }
    case 'templar_greathelm':
    case 'plate_cuirass':
    case 'plate_greaves':
    case 'plate_gauntlets': {
      // Bright cold peaks on metal that fan out from the sternum or the raised central ridge of a greave.
      const hubs =
        id === 'plate_cuirass'
          ? [
              [c, 46],
              [12, 24],
              [g.w - 12, 24],
            ]
          : id === 'templar_greathelm'
            ? [[c, 38]]
            : [
                [12, g.h - 5],
                [33, g.h - 7],
              ];
      for (const [cx, cy] of hubs) {
        for (const dir of [-1, 1])
          for (let j = 0; j < 2; j++) {
            const x = cx! + dir * (3 + j * 3),
              y = cy! - 19 - j * 2,
              xx = cx! + dir * (1 + j),
              yy = cy! - 2;
            layer.line(x, y, xx, yy, s[2]!);
            layer.line(x - 1, y + 1, xx - 1, yy, s[dir < 0 ? 6 : 4]!);
            layer.set(x - 1, y - 1, a[4]!);
          }
      }
      if (id === 'plate_cuirass') {
        buckle(layer, 22, 43);
        buckle(layer, 46, 43);
        for (let i = 0; i < 3; i++)
          piping(
            layer,
            [
              [25, 53 + 3 * i],
              [35, 55 + 3 * i],
              [45, 53 + 3 * i],
            ],
            'steel',
          );
      }
      break;
    }
    case 'chainmail':
    case 'chain_gauntlets': {
      // The edge of a gusset: two rows of butted links laid over an oxblood leather welt.
      const y = id === 'chainmail' ? 35 : 15;
      for (let x = 5; x < g.w - 3; x += 3) {
        const yy = y + Math.round(2 * Math.cos(x * 0.18));
        layer.fillRect(x, yy, 3, 2, r[2]!);
        layer.line(x, yy, x + 1, yy + 1, s[5]!);
        layer.set(x + 1, yy + 3, s[3]!);
      }
      layer.set(Math.round(c * 0.62), y - 1, s[4]!);
      break;
    }
    case 'leather_greaves':
    case 'hunter_boots':
    case 'iron_sabatons':
    case 'worn_boots':
    case 'cloth_trousers':
    case 'leather_gloves': {
      const boots = id.includes('boots') || id.includes('sabatons');
      const color: RampName = id === 'iron_sabatons' ? 'steel' : id === 'cloth_trousers' ? 'stone' : 'rust';
      for (const x of g.w === 24 ? [8] : [10, 30]) {
        lace(layer, x, boots ? 10 : 7, boots ? 15 : 8, 4);
        piping(
          layer,
          [
            [x - 2, 30],
            [x + 3, 28],
            [x + 7, 24],
          ],
          color,
        );
        piping(
          layer,
          [
            [x, 33],
            [x + 3, 31],
            [x + 7, 30],
          ],
          color,
        );
        if (boots) {
          for (let j = 0; j < 4; j++) layer.set(x - 5 + j * 3, g.h - 9, r[5]!);
        } else if (id === 'leather_greaves') buckle(layer, x + 2, 23);
      }
      break;
    }
    case 'plague_doctor_mask': {
      layer.strokeEllipse(22, 10, 10, 11, a[2]!);
      layer.line(24, 11, 27, 10, a[5]!);
      layer.line(24, 14, 27, 12, k[7]!);
      for (let i = 0; i < 4; i++) layer.set(7 + i * 3, 33 - i * 2, r[5]!);
      break;
    }
    default:
      return;
  }
  // Keep stitches on fabric, not eye slits or the gap between legs.
  for (let i = 0; i < g.data.length; i++) {
    const col = g.data[i]!,
      m = rampOf(col);
    if (col && m && col !== INK && layer.data[i]) g.data[i] = layer.data[i]!;
  }
}

/** Jeweller's milgrain, gem claws, and a dark return under the hoop. */
export function jewelry(g: PixelBuffer, id: string) {
  if (id.includes('ring') || id === 'iron_band') {
    const material = id.includes('blood') || id === 'signet_ring' ? 'gold' : id === 'bone_ring' ? 'bone' : 'steel';
    // Along the arc, not horizontally across the aperture.
    for (let j = 0; j < 11; j++) {
      const angle = (0.08 + j * 0.085) * Math.PI,
        x = Math.round(12 + Math.cos(angle) * 8),
        y = Math.round(13 + Math.sin(angle) * 6);
      if (g.get(x, y) && g.get(x, y) !== INK) {
        g.set(x, y, ramp(material, x < 12 ? 5 : 3));
        if (j % 3 === 0) g.set(x, y + 1, ramp(material, 2));
      }
    }
    if (id === 'blood_ruby_ring' || id === 'silver_ring') {
      for (const [x, y] of [
        [9, 4],
        [15, 4],
        [9, 7],
        [15, 7],
      ] as const) {
        g.set(x, y, ramp(material, 5));
        g.set(x + 1, y + 1, ramp(material, 2));
      }
      g.set(11, 4, b[6]!);
      g.set(12, 5, id === 'blood_ruby_ring' ? d[5]! : PAL.teal[5]!);
    }
  } else if (id.includes('medallion')) {
    for (const side of [-1, 1])
      for (let j = 0; j < 4; j++) {
        const x = 12 + side * (5 + (j % 2)),
          y = 10 + j * 2;
        if (g.get(x, y) !== INK && g.get(x, y)) g.set(x, y, side < 0 ? a[5]! : a[2]!);
      }
    g.set(12, 6, a[5]!);
  }
}
