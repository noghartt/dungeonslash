/**
 * The room diorama outside a fight (screen `room`): the backdrop for the dungeon and room type, the room's prop,
 * the hero walking in and idling, torchlight from the run's light meter. RunEvents of the room flash it: damage
 * makes the hero recoil with a red pulse, a sprung trap shakes the frame, a healed hero glows briefly.
 *
 * Reads the store and `appEvents`, never changes state. Recomposes at ~12 fps and presents the cached frame
 * in between (ART_DIRECTION §7).
 */
import { appEvents } from '../../../app/game';
import { gameStore } from '../../../app/store';
import { findAnyEvent } from '../../../sim/dungeon';
import type { GameState, RoomState, RunEvent } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { createHeroActor, heroLook } from '../../sprites';
import type { ActorSprite } from '../../sprites';
import type { Scene, SceneContext } from '../../stage';
import { drawFlame, roomBackdrop } from './backdrop';
import type { RoomBackdrop } from './backdrop';
import { propFor, propLights } from './props';
import type { PropArt } from './props';

const FRAME_MS = 1000 / 12;
const WALK_MS = 1100;
/** The hero's spot in a room (left third, facing the prop). */
export const HERO_X = 150;
/** Where the room's prop stands: centre stage, clear of the prompt panel on the right. */
export const PROP_X = 300;
const WALK_FROM = -50;

/** Rooms the hero has already walked into this session: coming back from a fight or a side screen skips the walk. */
const walkedIn = new Set<string>();

function roomKey(s: GameState): string | null {
  const r = s.run;
  if (!r?.room) return null;
  return `${r.id}|${r.depth}|${r.room.nodeId}`;
}

function heroKey(s: GameState): string {
  const h = s.hero;
  if (!h) return '';
  const eq = h.inventory.equipment;
  return `${h.origin}|${Object.values(eq).map((i) => i?.baseId ?? '-').join(',')}|${Object.values(h.body.parts).map((p) => p.condition).join(',')}`;
}

function artKeyOf(room: RoomState): string | undefined {
  if (room.prompt?.art) return room.prompt.art;
  const d = room.detail;
  if ('eventId' in d) {
    try {
      return findAnyEvent(d.eventId)?.art;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function propKey(room: RoomState): string {
  const d = room.detail;
  return `${room.nodeId}|${room.phase}|${JSON.stringify(d.type === 'merchant' ? { t: 'merchant' } : d)}|${room.prompt?.art ?? ''}`;
}

export class RoomScene implements Scene {
  private t = 0;
  private frame: PixelBuffer | null = null;
  private frameStep = -1;
  private hero: ActorSprite | null = null;
  private heroLookKey = '';
  private heroX = HERO_X;
  private walkStart = 0;
  private walking = false;
  private room = '';
  private prop: { key: string; art: PropArt | null } | null = null;
  private backdrop: RoomBackdrop | null = null;
  private hurtUntil = 0;
  private shakeUntil = 0;
  private healUntil = 0;
  private off: (() => void) | null = null;

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.frame = null;
    this.frameStep = -1;
    this.off = appEvents.on('run', (events) => this.onRun(events));
    this.sync(gameStore.get());
  }

  exit(): void {
    this.off?.();
    this.off = null;
    this.frame = null;
    this.hero = null;
  }

  private onRun(events: readonly RunEvent[]): void {
    for (const e of events) {
      if (e.type === 'damage' && e.damageType !== 'stress') {
        this.hurtUntil = this.t + 380;
        this.hero?.play('hit');
      }
      if (e.type === 'trapSprung' && !e.avoided) this.shakeUntil = this.t + 300;
      if (e.type === 'heal') this.healUntil = this.t + 500;
    }
  }

  /** Follow the store: a new room starts a walk-in, new gear rebuilds the hero, a changed room state the prop. */
  private sync(s: GameState): void {
    const key = roomKey(s);
    if (key && key !== this.room) {
      this.room = key;
      if (!walkedIn.has(key)) {
        walkedIn.add(key);
        if (walkedIn.size > 64) walkedIn.clear();
        this.walking = true;
        this.walkStart = this.t;
        this.heroX = WALK_FROM;
      } else {
        this.walking = false;
        this.heroX = HERO_X;
      }
    }
    const hk = heroKey(s);
    if (s.hero && (hk !== this.heroLookKey || !this.hero)) {
      this.heroLookKey = hk;
      this.hero = createHeroActor(heroLook(s.hero));
      this.hero.play(this.walking ? 'walk' : 'idle', { loop: true });
    }
    const room = s.run?.room;
    if (room) {
      const pk = propKey(room);
      if (this.prop?.key !== pk) this.prop = { key: pk, art: propFor(room, artKeyOf(room)) };
      this.backdrop = roomBackdrop({ dungeon: s.run!.dungeon, roomType: room.type, variant: room.variant, seed: room.seed, depth: s.run!.depth });
    }
  }

  update(dtMs: number): void {
    this.t += dtMs;
    this.hero?.update(dtMs);
    if (this.walking) {
      const p = Math.min(1, (this.t - this.walkStart) / WALK_MS);
      this.heroX = Math.round(WALK_FROM + (HERO_X - WALK_FROM) * p);
      if (p >= 1) {
        this.walking = false;
        this.hero?.play('idle', { loop: true });
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const step = Math.floor(this.t / FRAME_MS);
    if (!this.frame || step !== this.frameStep) {
      this.frameStep = step;
      this.sync(gameStore.get());
      this.frame = this.compose();
    }
    if (this.t < this.shakeUntil) {
      const k = Math.floor(this.t / 40) % 4;
      putBuffer(ctx, this.frame, k === 0 ? 2 : k === 2 ? -2 : 0, k === 1 ? 1 : 0);
    } else putBuffer(ctx, this.frame);
  }

  private compose(): PixelBuffer {
    const s = gameStore.get();
    const run = s.run;
    const bd = this.backdrop ?? roomBackdrop({ dungeon: run?.dungeon ?? 'ossuary', roomType: run?.room?.type ?? 'event' });
    const light = run?.light ?? 60;
    const f = bd.begin(this.t, light);
    const floor = bd.floorY;
    // the prop
    const prop = this.prop?.art ?? null;
    const px = PROP_X;
    let py = floor - 6;
    if (prop) {
      if (prop.hanging) {
        f.put(prop.buf, px - prop.ax, 0, prop.glow, { actor: false });
        py = prop.buf.h;
      } else {
        this.shadow(f.g, px, floor - 2, Math.round(prop.buf.w / 2));
        f.put(prop.buf, px - prop.ax, py - prop.ay, prop.glow, { actor: false });
      }
      f.lights.push(...propLights(prop, px, py));
      // a dim warm pool on the room's point of interest, so it reads in every band but pitch black
      if (light > 0 && !prop.hanging) f.lights.push({ x: px, y: py - 34, radius: 96, color: [1.0, 0.86, 0.7], intensity: 0.42, flicker: 0.1, seed: 61 });
    }
    // the hero
    const hero = this.hero;
    if (hero) {
      const hx = this.heroX;
      this.shadow(f.g, hx + 2, floor, 22);
      hero.draw(f.g, hx, floor, { emissive: f.emissive, occlusion: f.occ });
      const lantern = hero.attach('offhand') ?? hero.attach('chest') ?? [10, -50];
      f.addHeroLight(hx + lantern[0], floor + lantern[1]);
    }
    const t = this.t;
    const hurt = t < this.hurtUntil;
    const heal = t < this.healUntil;
    return bd.finish(f, {
      after: (g) => {
        if (prop) for (const fl of prop.flames) drawFlame(g, px + fl.dx, (prop.hanging ? prop.buf.h : py) + fl.dy, fl.size, t, fl.dx);
        if (hurt) this.vignette(g, PAL.blood[3]!, 1 - (this.hurtUntil - t) / 380);
        else if (heal) this.vignette(g, PAL.sick[3]!, 1 - (this.healUntil - t) / 500);
      },
    });
  }

  /** Dithered contact shadow on the floor. */
  private shadow(g: PixelBuffer, cx: number, cy: number, w: number): void {
    for (let y = -3; y <= 3; y++) {
      for (let x = -w; x <= w; x++) {
        const d = (x / w) ** 2 + (y / 3) ** 2;
        if (d < 1 && 1 - d > bayer4(cx + x, cy + y) * 0.8) g.set(cx + x, cy + y, PAL.stone[0]!);
      }
    }
  }

  /** A stepped vignette pulse at the frame edges (hurt red / heal green), fading with `p` 0..1. */
  private vignette(g: PixelBuffer, color: number, p: number): void {
    const strength = 1 - p;
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const dx = Math.abs(x - 320) / 320;
        const dy = Math.abs(y - 180) / 180;
        const d = Math.max(dx, dy);
        if (d < 0.78) continue;
        if ((d - 0.78) * 4.5 * strength > bayer4(x, y)) g.set(x, y, color);
      }
    }
  }
}
