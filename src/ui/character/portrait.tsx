/**
 * Character portrait: the hero's bust from the paper doll (`heroPortraitCanvas`, 48 px, framed). Callers that only
 * know an origin (older code) get the drawn placeholder bust below.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { OriginId } from '../../data/ids';
import { heroLook, heroPortraitCanvas } from '../../render/sprites';
import type { Hero } from '../../sim/types';
import { Icon } from '../base';
import { disc, readPalette } from '../tree/draw';

const W = 40;
const H = 48;

function draw(g: CanvasRenderingContext2D, origin: OriginId): void {
  const p = readPalette();
  const r = (x: number, y: number, w: number, h: number, c: string): void => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  // backdrop: a gothic niche
  r(0, 0, W, H, p.void);
  r(4, 6, 32, 42, p.stone900);
  disc(g, 20, 14, 16, p.stone900);
  r(0, 30, W, 18, p.void);
  r(4, 30, 32, 18, p.stone900);
  for (let y = 8; y < H; y += 4) r(5, y, 1, 2, p.stone800);
  for (let y = 10; y < H; y += 4) r(34, y, 1, 2, p.stone800);
  // shoulders and chest
  const cloak = origin === 'templar' ? p.stone500 : origin === 'hunter' ? '#3a2a22' : origin === 'occultist' ? '#2a1830' : '#2c2a22';
  r(8, 36, 24, 12, cloak);
  r(6, 40, 28, 8, cloak);
  r(12, 34, 16, 3, cloak);
  // face
  r(15, 19, 10, 12, '#8a7562');
  r(16, 30, 8, 3, '#6d5a4b');
  r(17, 23, 2, 1, '#000');
  r(21, 23, 2, 1, '#000');
  r(19, 26, 1, 2, '#5a4a3d');
  if (origin === 'templar') {
    // great helm with a cross slit
    r(13, 12, 14, 20, p.stone400);
    r(14, 11, 12, 1, p.stone400);
    r(13, 22, 14, 1, '#000');
    r(19, 16, 2, 12, '#000');
    r(13, 12, 1, 20, p.stone600);
    r(26, 12, 1, 20, p.stone600);
    r(16, 36, 8, 1, p.gold);
    r(19, 37, 2, 8, p.blood);
    r(17, 39, 6, 2, p.blood);
  } else if (origin === 'hunter') {
    // tricorn and a scarf
    r(9, 15, 22, 3, '#1c1410');
    r(13, 9, 14, 7, '#1c1410');
    r(12, 14, 16, 1, p.goldDim);
    r(14, 28, 12, 5, p.blood);
    r(22, 33, 3, 6, p.blood);
  } else if (origin === 'occultist') {
    // deep hood, the face in shadow, a glowing sigil
    r(11, 10, 18, 26, '#2a1830');
    r(12, 9, 16, 1, '#2a1830');
    r(15, 18, 10, 12, '#120a14');
    r(17, 23, 2, 1, p.holy);
    r(21, 23, 2, 1, p.holy);
    r(18, 38, 4, 4, p.ember);
    r(19, 37, 2, 6, p.ember);
  } else {
    // wide-brimmed hat, lantern glint
    r(7, 16, 26, 2, '#1e1b16');
    r(13, 9, 14, 8, '#1e1b16');
    r(13, 15, 14, 1, '#4a3a2a');
    r(28, 38, 4, 6, p.gold);
    r(29, 39, 2, 4, p.holy);
  }
  // frame
  g.strokeStyle = p.goldDim;
  r(0, 0, W, 1, p.goldDim);
  r(0, H - 1, W, 1, p.goldDim);
  r(0, 0, 1, H, p.goldDim);
  r(W - 1, 0, 1, H, p.goldDim);
}

function OriginPortrait({ origin }: { origin: OriginId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) draw(g, origin);
  }, [origin]);
  return <canvas ref={ref} class="ds-portrait" width={W} height={H} data-testid="sheet-portrait" />;
}

export function Portrait({ hero, origin }: { hero?: Hero; origin?: OriginId }) {
  // cached per look key by the sprite module: cheap to ask on every render
  if (hero) return <Icon source={heroPortraitCanvas(heroLook(hero), { size: 48, frame: true })} class="ds-portrait" testid="sheet-portrait" />;
  return <OriginPortrait origin={origin ?? 'templar'} />;
}
