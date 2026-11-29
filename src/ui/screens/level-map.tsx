/**
 * Level map (GDD §9.1, §11): the level's DAG on an unrolled scroll (canvas scene `src/render/scenes/map`), the
 * exploration HUD, the rooms you may enter next with what entering costs, and a legend. Which rooms are reachable
 * comes from `availableMoves` (sim); a click calls `game.moveTo(id)`.
 *
 * Touch: the first tap on a chart node shows what it is and what entering costs (its tip, the node lit); a second tap
 * on a reachable node enters it. The rows of the path panel are labelled actions: a tap enters, a long press tips.
 *
 * Test ids: `screen-level_map` (host), `map-chart`, `map-node-<id>` (data-state current|reachable|visited|known|
 * fled|unknown, data-type = the room type shown or `unknown`, data-row, data-flooded on a room known to stand under water), `map-move-<id>`, `map-return-bell` (+ `return-bell-*`),
 * `map-legend`, `map-path`.
 */
import { effect } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { registerScene } from '../../app/scenes';
import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { run as runSignal, state } from '../../app/store';
import { cachedCanvas } from '../../render/pixel/canvas';
import { glyphKind, showsFlood } from '../../render/scenes/map/draw';
import { glyph, sigil } from '../../render/scenes/map/glyphs';
import type { GlyphKind } from '../../render/scenes/map/glyphs';
import { layoutChart } from '../../render/scenes/map/model';
import type { Chart, ChartNode } from '../../render/scenes/map/model';
import { MapScene } from '../../render/scenes/map/scene';
import { mapView, setMapView } from '../../render/scenes/map/view';
import { findDungeon } from '../../data/dungeons';
import { availableMoves } from '../../sim/dungeon';
import { floodLightLoss } from '../../sim/run';
import { formatModifier } from '../../sim/stats';
import type { RoomType } from '../../data/ids';
import type { GameState } from '../../sim/types';
import { Button, Icon, Panel, clickFromTouch, hideTooltip, inputKind, isTouch, pressGesture, showTooltip, tooltip, touchTip, touchTipOf, viewPoint } from '../base';
import { ReturnBell } from '../run/bell';
import { RunHud } from '../run/hud';
import { BAND_NAMES, ROOM_TYPES, plural } from '../run/labels';
import { movePreview } from '../run/model';
import '../run/run.css';
import { Skeleton } from './skeleton';

registerScene('level_map', () => new MapScene());

const glyphCanvas = (kind: GlyphKind, st: 'known' | 'unknown' = 'known') => cachedCanvas(`map/glyph-canvas/${kind}/${st}`, () => glyph(kind, st));
const sigilCanvas = (kind: GlyphKind) => cachedCanvas(`map/sigil-canvas/${kind}`, () => sigil(kind));

const LEGEND: RoomType[] = ['combat', 'elite', 'treasure', 'curio', 'trap', 'shrine', 'rest', 'merchant', 'event', 'exit', 'boss'];

function NodeTip({ n, s }: { n: ChartNode; s: GameState }) {
  const kind = glyphKind(n);
  const info = kind === 'unknown' ? null : ROOM_TYPES[kind];
  const preview = n.state === 'reachable' ? movePreview(s, n.id) : null;
  return (
    <div class="run-tip">
      <p>{info ? info.blurb : 'Unseen. Walk closer and it will show itself.'}</p>
      {n.state === 'visited' && <p class="ds-dim">Already walked.</p>}
      {n.state === 'fled' && <p class="ds-dim">You slipped past this one: no spoils, and it will not fight again.</p>}
      {n.node.trapDetected && !n.node.visited && <p class="run-tip--cost">You found this trap and turned back. It waits, armed — you know where it is.</p>}
      {showsFlood(n) && <p class="run-tip--cost">{floodLine(s)}</p>}
      {n.state === 'current' && <p class="ds-dim">You stand here.</p>}
      {preview && (
        <>
          <p class="run-tip--cost">{`Light → ${preview.lightAfter} (${BAND_NAMES[preview.bandAfter]})`}</p>
          {preview.bandFx.roomStress > 0 && <p class="run-tip--stress">{`+${preview.bandFx.roomStress} stress from the dark`}</p>}
          {preview.meal === 'eat' && <p>A meal is due: one ration.</p>}
          {preview.meal === 'starve' && <p class="ds-blood">A meal is due and you have no ration.</p>}
          {(kind === 'combat' || kind === 'elite' || kind === 'unknown') && <p class="ds-dim">{`Ambush ${preview.bandFx.ambush}% before Perception.`}</p>}
        </>
      )}
    </div>
  );
}

/** What a flooded room costs this hero, in the numbers of the dungeon's own rule (`DungeonDef.flood`, ADR 0029). */
function floodLine(s: GameState): string {
  const flood = s.run ? findDungeon(s.run.dungeon)?.flood : undefined;
  if (!flood) return 'Flooded.';
  const mods = (flood.bonus.modifiers ?? []).map((m) => formatModifier(m)).join(', ');
  // what the sim will charge THIS hero (a Lantern Bearer loses half): asked of the sim, not read off the def
  return `Flooded: −${floodLightLoss(s, flood)} light on the way in${mods ? `; a fight here is fought in the water (${mods})` : ''}.`;
}

function nodeTitle(n: ChartNode): string {
  const kind = glyphKind(n);
  return kind === 'unknown' ? 'Unknown room' : ROOM_TYPES[kind].name;
}

/**
 * A finger on a chart node: the first tap (or a hold) shows what it is, a second tap on a reachable one enters it.
 * `el` is the node's button (the tip's anchor).
 */
function touchNode(e: PointerEvent, n: ChartNode, el: Element): void {
  const enterable = n.state === 'reachable';
  const picked = touchTipOf(el);
  const pick = (x: number, y: number): void => {
    setMapView({ hover: n.id });
    showTooltip(el, <NodeTip n={n} s={state.peek()} />, nodeTitle(n), el, { touch: viewPoint(x, y) });
  };
  pressGesture(e, {
    onHold: pick,
    onTap: (x, y) => {
      if (!picked) return pick(x, y);
      hideTooltip(el);
      if (enterable) game.moveTo(n.id);
      else setMapView({ hover: null });
    },
  });
}

/**
 * Transparent hit buttons over the chart nodes drawn by the scene (same layout: `layoutChart`). Each button sits in a
 * hit wrapper that owns hover and touch: a room you cannot enter keeps its native `disabled` button (no focus, no
 * click) with `pointer-events: none`, so the wrapper is what every pointer — mouse, pen, finger, on any device —
 * actually touches (iOS delivers nothing to a disabled control). The tooltip is anchored on the button.
 */
function ChartHits({ chart }: { chart: Chart }) {
  const R0 = chart.rect;
  const buttonOf = (e: Event): Element => (e.currentTarget as Element).firstElementChild ?? (e.currentTarget as Element);
  return (
    <div class="map-chart" data-testid="map-chart" style={{ left: `${R0.x}px`, top: `${R0.y}px`, width: `${R0.w}px`, height: `${R0.h}px` }}>
      {chart.nodes.map((n) => {
        const r = n.r + 1;
        const kind = glyphKind(n);
        const enterable = n.state === 'reachable';
        return (
          <span
            key={n.id}
            class={`map-node-hit ${enterable ? '' : 'map-node-hit--off'}`}
            style={{ left: `${n.x - R0.x - r}px`, top: `${n.y - R0.y - r}px`, width: `${r * 2}px`, height: `${r * 2}px` }}
            onPointerEnter={(e) => {
              if (isTouch(e)) return;
              const el = buttonOf(e);
              setMapView({ hover: n.id });
              showTooltip(el, <NodeTip n={n} s={state.peek()} />, nodeTitle(n), el);
            }}
            onPointerLeave={(e) => {
              if (isTouch(e)) return;
              if (mapView.peek().hover === n.id) setMapView({ hover: null });
              hideTooltip(buttonOf(e));
            }}
            onPointerDown={(e) => touchNode(e, n, buttonOf(e))}
          >
            <button
              type="button"
              class={`map-node map-node--${n.state}`}
              data-testid={`map-node-${n.id}`}
              data-state={n.state}
              data-type={kind}
              data-row={n.node.row}
              data-trap-detected={n.node.trapDetected ? 'true' : undefined}
              data-flooded={showsFlood(n) ? 'true' : undefined}
              aria-label={nodeTitle(n)}
              disabled={!enterable}
              onClick={(e) => {
                // a finger's taps are answered on pointerup (above): first look, then go
                if (clickFromTouch(e)) return;
                hideTooltip(e.currentTarget);
                if (enterable) game.moveTo(n.id);
              }}
            />
          </span>
        );
      })}
    </div>
  );
}

function PathPanel({ chart, s }: { chart: Chart; s: GameState }) {
  const moves = chart.nodes.filter((n) => n.state === 'reachable');
  const preview = movePreview(s);
  return (
    <Panel class="map-side map-side--right" testid="map-path">
      {preview && (
        <div class="map-cost">
          <span class="ds-label">The way on</span>
          <span>{`Light ${s.run?.light ?? 0} → ${preview.lightAfter}`}</span>
          <span class={preview.bandAfter === 'pitch_black' || preview.bandAfter === 'dark' ? 'ds-blood' : 'ds-dim'}>{BAND_NAMES[preview.bandAfter]}</span>
          {preview.meal !== 'none' && <span class={preview.meal === 'starve' ? 'ds-blood' : ''}>{preview.meal === 'eat' ? 'Eat a ration' : 'Starve'}</span>}
        </div>
      )}
      <div class="map-moves">
        {moves.map((n) => {
          const kind = glyphKind(n);
          return (
            <button
              key={n.id}
              type="button"
              class="map-move"
              data-testid={`map-move-${n.id}`}
              onPointerEnter={(e) => {
                if (isTouch(e)) return;
                setMapView({ hover: n.id });
                showTooltip(e.currentTarget, <NodeTip n={n} s={state.peek()} />, nodeTitle(n), e.currentTarget);
              }}
              onPointerLeave={(e) => {
                if (isTouch(e)) return;
                if (mapView.peek().hover === n.id) setMapView({ hover: null });
                hideTooltip(e.currentTarget);
              }}
              onPointerDown={(e) => {
                const el = e.currentTarget;
                touchTip(e, el, (at) => {
                  setMapView({ hover: n.id });
                  showTooltip(el, <NodeTip n={n} s={state.peek()} />, nodeTitle(n), el, { touch: at });
                }, 'hold');
              }}
              onClick={() => game.moveTo(n.id)}
            >
              <Icon source={glyphCanvas(kind, kind === 'unknown' ? 'unknown' : 'known')} />
              <span class="map-move__text">
                <span class="map-move__name">{nodeTitle(n)}</span>
              </span>
            </button>
          );
        })}
        {!moves.length && <p class="ds-dim">No way on from here.</p>}
      </div>
      <div class="map-foot">
        <Tally s={s} />
        <ReturnBell prefix="map" />
      </div>
    </Panel>
  );
}

function Tally({ s }: { s: GameState }) {
  const c = s.run?.counters;
  if (!c) return null;
  return (
    <div class="map-tally" data-testid="map-tally">
      <span>{`${plural(c.roomsCleared, 'room')} · ${plural(c.kills, 'kill')} · ${c.xpGained} XP`}</span>
    </div>
  );
}

function LegendPanel({ s }: { s: GameState }) {
  const r = s.run;
  if (!r) return null;
  return (
    <Panel class="map-side map-side--left" testid="map-legend">
      <div class="map-legend">
        {LEGEND.map((k) => (
          <span key={k} class="map-legend__item">
            <Icon source={sigilCanvas(k)} />
            <span>{ROOM_TYPES[k].name}</span>
          </span>
        ))}
        <span class="map-legend__item">
          <Icon source={sigilCanvas('unknown')} />
          <span>Unseen</span>
        </span>
      </div>
    </Panel>
  );
}

export function LevelMapScreen(_props: ScreenProps) {
  const r = runSignal.value;
  const s = state.value;
  const moves = r && r.status === 'map' ? availableMoves(r.map, r.position) : [];
  const chart = r ? layoutChart(r.map, r.position, moves) : null;
  useEffect(() => () => hideTooltip(), []);
  // a finger's pick lasts as long as its tip: a press elsewhere takes both down
  useEffect(
    () =>
      effect(() => {
        if (tooltip.value === null && inputKind.peek() === 'touch' && mapView.peek().hover !== null) setMapView({ hover: null });
      }),
    [],
  );
  if (!r || !chart) {
    // skeleton (sim stubbed): the placeholder flow keeps the shell walkable
    return (
      <div class="ds-screen">
        <Skeleton
          screen="level_map"
          title="Level map"
          note="The map of the level goes here."
          actions={[
            { id: 'enter-room', label: 'Enter a room', primary: true, skeletonOnly: true, onClick: () => game.skeletonStep('enterRoom') },
            { id: 'ambush', label: 'Ambush!', skeletonOnly: true, onClick: () => game.skeletonStep('startBattle') },
          ]}
        />
      </div>
    );
  }
  return (
    <div class="ds-screen run-screen map-screen">
      <RunHud />
      <ChartHits chart={chart} />
      <LegendPanel s={s} />
      <PathPanel chart={chart} s={s} />
    </div>
  );
}
