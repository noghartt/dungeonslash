/**
 * Level map (GDD §9.1, §11): the level's DAG on an unrolled scroll (canvas scene `src/render/scenes/map`), the
 * exploration HUD, the rooms you may enter next with what entering costs, and a legend. Which rooms are reachable
 * comes from `availableMoves` (sim); a click calls `game.moveTo(id)`.
 *
 * Test ids: `screen-level_map` (host), `map-chart`, `map-node-<id>` (data-state current|reachable|visited|known|
 * unknown, data-type = the room type shown or `unknown`, data-row), `map-move-<id>`, `map-scroll-up|down`,
 * `map-legend`, `map-path`.
 */
import { useEffect, useRef } from 'preact/hooks';
import { registerScene } from '../../app/scenes';
import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { run as runSignal, state } from '../../app/store';
import { cachedCanvas } from '../../render/pixel/canvas';
import { glyphKind } from '../../render/scenes/map/draw';
import { glyph } from '../../render/scenes/map/glyphs';
import type { GlyphKind } from '../../render/scenes/map/glyphs';
import { clampScroll, focusScroll, layoutChart } from '../../render/scenes/map/model';
import type { Chart, ChartNode } from '../../render/scenes/map/model';
import { MapScene } from '../../render/scenes/map/scene';
import { MAP_VIEW, mapView, setMapView } from '../../render/scenes/map/view';
import { availableMoves } from '../../sim/dungeon';
import { canExtract } from '../../sim/run';
import type { RoomType } from '../../data/ids';
import type { GameState } from '../../sim/types';
import { Button, Icon, Panel, hideTooltip, showTooltip } from '../base';
import { RunHud } from '../run/hud';
import { BAND_NAMES, ROOM_TYPES, plural } from '../run/labels';
import { movePreview } from '../run/model';
import '../run/run.css';
import { Skeleton } from './skeleton';

registerScene('level_map', () => new MapScene());

const glyphCanvas = (kind: GlyphKind, st: 'known' | 'unknown' = 'known') => cachedCanvas(`map/glyph-canvas/${kind}/${st}`, () => glyph(kind, st));

const LEGEND: RoomType[] = ['combat', 'elite', 'treasure', 'curio', 'trap', 'shrine', 'rest', 'merchant', 'event', 'exit', 'boss'];

function NodeTip({ n, s }: { n: ChartNode; s: GameState }) {
  const kind = glyphKind(n);
  const info = kind === 'unknown' ? null : ROOM_TYPES[kind];
  const preview = n.state === 'reachable' ? movePreview(s, n.id) : null;
  return (
    <div class="run-tip">
      <p>{info ? info.blurb : 'Unseen. Walk closer and it will show itself.'}</p>
      {n.state === 'visited' && <p class="ds-dim">Already walked.</p>}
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

function nodeTitle(n: ChartNode): string {
  const kind = glyphKind(n);
  return kind === 'unknown' ? 'Unknown room' : ROOM_TYPES[kind].name;
}

/** Transparent hit buttons over the chart nodes drawn by the scene. */
function ChartHits({ chart, scroll }: { chart: Chart; scroll: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; scroll: number; moved: boolean } | null>(null);
  const setScroll = (v: number): void => setMapView({ scroll: clampScroll(chart, v, MAP_VIEW.h) });
  return (
    <div
      ref={ref}
      class="map-chart"
      data-testid="map-chart"
      style={{ left: `${MAP_VIEW.x}px`, top: `${MAP_VIEW.top}px`, width: `${chart.w + 24}px`, height: `${MAP_VIEW.h}px` }}
      onWheel={(e) => {
        e.preventDefault();
        setScroll(mapView.peek().scroll + Math.sign(e.deltaY) * 24);
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.map-node')) return;
        drag.current = { y: e.clientY, scroll: mapView.peek().scroll, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !ref.current) return;
        const scale = ref.current.getBoundingClientRect().height / MAP_VIEW.h || 1;
        setScroll(d.scroll - (e.clientY - d.y) / scale);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
    >
      {chart.nodes.map((n) => {
        const y = n.y - scroll;
        const visible = y > -6 && y < MAP_VIEW.h + 6;
        const r = n.node.type === 'boss' ? 15 : 10;
        const kind = glyphKind(n);
        const enterable = n.state === 'reachable';
        return (
          <button
            key={n.id}
            type="button"
            class={`map-node map-node--${n.state}`}
            style={{ left: `${n.x + 12 - r}px`, top: `${y - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, visibility: visible ? 'visible' : 'hidden' }}
            data-testid={`map-node-${n.id}`}
            data-state={n.state}
            data-type={kind}
            data-row={n.node.row}
            aria-label={nodeTitle(n)}
            disabled={!enterable}
            onPointerEnter={(e) => {
              setMapView({ hover: n.id });
              showTooltip(e.currentTarget, <NodeTip n={n} s={state.peek()} />, nodeTitle(n), e.currentTarget);
            }}
            onPointerLeave={(e) => {
              if (mapView.peek().hover === n.id) setMapView({ hover: null });
              hideTooltip(e.currentTarget);
            }}
            onClick={(e) => {
              hideTooltip(e.currentTarget);
              if (enterable) game.moveTo(n.id);
            }}
          />
        );
      })}
      <span class="map-chart__sr" data-testid="map-scroll" data-scroll={scroll} data-max={Math.max(0, chart.h - MAP_VIEW.h)} />
    </div>
  );
}

function PathPanel({ chart, s }: { chart: Chart; s: GameState }) {
  const moves = chart.nodes.filter((n) => n.state === 'reachable');
  const preview = movePreview(s);
  return (
    <Panel title="The way on" class="map-side map-side--right" testid="map-path">
      {preview && (
        <div class="map-cost">
          <span class="ds-label">Each step</span>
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
              onPointerEnter={() => setMapView({ hover: n.id })}
              onPointerLeave={() => mapView.peek().hover === n.id && setMapView({ hover: null })}
              onClick={() => game.moveTo(n.id)}
            >
              <Icon source={glyphCanvas(kind, kind === 'unknown' ? 'unknown' : 'known')} />
              <span class="map-move__text">
                <span class="map-move__name">{nodeTitle(n)}</span>
                <span class="map-move__blurb">{kind === 'unknown' ? 'Unseen' : ROOM_TYPES[kind].blurb}</span>
              </span>
            </button>
          );
        })}
        {!moves.length && <p class="ds-dim">No way on from here.</p>}
      </div>
      <BellButton s={s} />
    </Panel>
  );
}

/** Ring the return bell (extraction anywhere outside a fight) when the sim says it is possible. */
export function BellButton({ s }: { s: GameState }) {
  let method: string | null = null;
  try {
    method = canExtract(s);
  } catch {
    method = null;
  }
  if (method !== 'return_bell') return null;
  return (
    <Button testid="map-return-bell" size="small" block onClick={() => game.extract('return_bell')} title="The Gravedigger drags you up with everything you carry. Spends the bell.">
      Ring the return bell
    </Button>
  );
}

function LegendPanel({ s }: { s: GameState }) {
  const r = s.run;
  if (!r) return null;
  const c = r.counters;
  return (
    <Panel title="Key" class="map-side map-side--left" testid="map-legend">
      <div class="map-legend">
        {LEGEND.map((k) => (
          <span key={k} class="map-legend__item">
            <Icon source={glyphCanvas(k)} />
            <span>{ROOM_TYPES[k].name}</span>
          </span>
        ))}
        <span class="map-legend__item">
          <Icon source={glyphCanvas('unknown', 'unknown')} />
          <span>Unseen</span>
        </span>
      </div>
      <div class="map-tally">
        <span>{plural(c.roomsCleared, 'room')} cleared</span>
        <span>{plural(c.kills, 'kill')}</span>
        <span>{`${c.xpGained} XP`}</span>
      </div>
    </Panel>
  );
}

export function LevelMapScreen(_props: ScreenProps) {
  const r = runSignal.value;
  const s = state.value;
  const view = mapView.value;
  const moves = r && r.status === 'map' ? availableMoves(r.map, r.position) : [];
  const chart = r ? layoutChart(r.map, r.position, moves) : null;
  const key = r ? `${r.id}|${r.depth}|${r.position ?? ''}` : '';
  useEffect(() => {
    if (!chart || !r) return;
    if (view.key !== key) setMapView({ key, scroll: focusScroll(chart, r.position, MAP_VIEW.h), hover: null });
  }, [key]);
  useEffect(() => () => hideTooltip(), []);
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
  const scroll = clampScroll(chart, view.scroll, MAP_VIEW.h);
  return (
    <div class="ds-screen run-screen map-screen">
      <RunHud />
      <LegendPanel s={s} />
      <ChartHits chart={chart} scroll={scroll} />
      <PathPanel chart={chart} s={s} />
    </div>
  );
}
