/**
 * The passive tree chart: a 640×360 canvas (static layer cached per zoom and allocation, animated bits drawn per
 * frame) plus an invisible, hit-testable button per visible node (`tree-node-<id>`, for the mouse, the keyboard
 * and e2e scenarios). Pan by dragging, zoom with the wheel or the controller.
 *
 * Touch: one finger pans, two fingers pinch (discrete zoom levels, `pinchZoom`) and pan with their midpoint; a tap on
 * a node PICKS it (`onTouchPick`, the screen then offers an explicit Allocate button), a tap on the empty chart
 * drops the pick (`onTouchBackground`). A tap never allocates.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { nearestInDirection, padFocus, registerPadHandler } from '../../app/input';
import { VIEW_H, VIEW_W } from '../../data/ids';
import { TOUCH_SLOP, clickFromTouch, focusFromTouch, isTouch } from '../base';
import { TREE_NODES, findTreeNode } from '../../data/tree';
import type { TreeNodeId } from '../../sim/types';
import { drawFrame, readPalette, renderStaticLayer } from './draw';
import type { StaticLayer, TreePalette } from './draw';
import { distance, midpoint, pinchZoom } from './gesture';
import type { Pt } from './gesture';
import { CLUSTER_LABELS, DEFAULT_ZOOM, ZOOMS, layerPos, layerSize, nodeRadius } from './model';
import type { NodeState } from './model';

export interface TreeViewControl {
  zoomBy(delta: number, anchor?: { x: number; y: number }): void;
  centerOn(id: TreeNodeId): void;
}

export interface TreeViewProps {
  states: ReadonlyMap<TreeNodeId, NodeState>;
  /** Changes whenever `states` does (cache key of the static layer). */
  statesKey: string;
  matches: readonly TreeNodeId[];
  hovered: TreeNodeId | null;
  path: TreeNodeId[];
  pathAffordable: boolean;
  refundTarget: TreeNodeId | null;
  /** Node to centre on when the view opens. */
  initialFocus: TreeNodeId;
  /** View pixels covered by the screen's top bar (no hit areas there). */
  insetTop: number;
  control: { current: TreeViewControl | null };
  onZoomChange?: (zoom: number) => void;
  onHover: (id: TreeNodeId | null, anchor: Element | null) => void;
  onActivate: (id: TreeNodeId) => void;
  /** Touch: a tap on a node (instead of `onActivate`). */
  onTouchPick?: (id: TreeNodeId, anchor: Element) => void;
  /** Touch: a tap on the chart away from any node. */
  onTouchBackground?: () => void;
}

const W = VIEW_W;
const H = VIEW_H;
const DRAG_THRESHOLD = 3;

function centredOffset(id: TreeNodeId, zoom: number): { x: number; y: number } {
  const node = findTreeNode(id) ?? { x: 0, y: 0 };
  const lp = layerPos(node, zoom);
  return { x: Math.round(W / 2 - lp.x), y: Math.round(H / 2 - lp.y) };
}

function clampOffset(off: { x: number; y: number }, zoom: number): { x: number; y: number } {
  const size = layerSize(zoom);
  return {
    x: Math.min(Math.round(W / 2), Math.max(Math.round(W / 2 - size), off.x)),
    y: Math.min(Math.round(H / 2), Math.max(Math.round(H / 2 - size), off.y)),
  };
}

/**
 * Cluster names on the chart: at the wheel's centre, or on the plate's rim below / above it when a node would sit
 * under the text; hidden when every spot is taken (and at the overview zoom).
 */
function placeLabels(zoom: number): { key: string; name: string; x: number; y: number }[] {
  if (zoom < 1) return [];
  const s = ZOOMS[zoom] as number;
  const boxes = TREE_NODES.map((n) => {
    const p = layerPos(n, zoom);
    const r = nodeRadius(n.kind, zoom) + 1;
    return { x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r };
  });
  const out: { key: string; name: string; x: number; y: number }[] = [];
  for (const l of CLUSTER_LABELS) {
    const c = layerPos(l, zoom);
    const halfW = Math.ceil((l.name.length * 6) / 2) + 1;
    const rim = Math.round(80 * s) - 6;
    for (const dy of [0, rim, -rim]) {
      const y = c.y + dy;
      const hit = boxes.some((b) => b.x1 >= c.x - halfW && b.x0 <= c.x + halfW && b.y1 >= y - 5 && b.y0 <= y + 5);
      if (!hit) {
        out.push({ key: l.key, name: l.name, x: c.x, y });
        break;
      }
    }
  }
  return out;
}

export function TreeView(props: TreeViewProps) {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [off, setOff] = useState(() => centredOffset(props.initialFocus, DEFAULT_ZOOM));
  const offRef = useRef(off);
  offRef.current = off;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hitsRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const palette = useMemo<TreePalette>(() => readPalette(), []);
  const layers = useRef(new Map<number, StaticLayer>());
  const layersKey = useRef('');
  const suppressClick = useRef(false);

  const layerFor = (z: number): StaticLayer => {
    const key = propsRef.current.statesKey;
    if (layersKey.current !== key) {
      layers.current.clear();
      layersKey.current = key;
    }
    let layer = layers.current.get(z);
    if (!layer) {
      layer = renderStaticLayer({ zoom: z, states: propsRef.current.states, palette });
      layers.current.set(z, layer);
    }
    return layer;
  };

  // controller for the screen's buttons, search and scenarios
  props.control.current = {
    zoomBy(delta, anchor = { x: W / 2, y: H / 2 }) {
      const from = zoomRef.current;
      const to = Math.max(0, Math.min(ZOOMS.length - 1, from + delta));
      if (to === from) return;
      const s0 = ZOOMS[from] as number;
      const s1 = ZOOMS[to] as number;
      const h0 = (layerSize(from) - 1) / 2;
      const h1 = (layerSize(to) - 1) / 2;
      const wx = (anchor.x - offRef.current.x - h0) / s0;
      const wy = (anchor.y - offRef.current.y - h0) / s0;
      // the overview fits the whole constellation, centred below the top bar
      const next =
        to === 0
          ? { x: Math.round(W / 2 - h1), y: Math.round((H + propsRef.current.insetTop) / 2 - h1) }
          : clampOffset({ x: Math.round(anchor.x - (wx * s1 + h1)), y: Math.round(anchor.y - (wy * s1 + h1)) }, to);
      // the refs follow at once: a pinch may zoom and pan again before the next render
      zoomRef.current = to;
      offRef.current = next;
      setZoom(to);
      setOff(next);
      propsRef.current.onZoomChange?.(to);
    },
    centerOn(id) {
      setOff(clampOffset(centredOffset(id, zoomRef.current), zoomRef.current));
    },
  };

  // the gamepad (ADR 0033): from a focused node the directions walk the whole constellation, panning to nodes off
  // the chart; the node's hit button then takes the focus (confirm = its click = allocate)
  const padTarget = useRef<TreeNodeId | null>(null);
  useEffect(
    () =>
      registerPadHandler({
        nav(dir, focused) {
          const id = focused?.dataset['testid']?.startsWith('tree-node-') ? (focused.dataset['testid'].slice(10) as TreeNodeId) : null;
          const from = id ? findTreeNode(id) : undefined;
          if (!from || !rootRef.current?.contains(focused ?? null)) return false;
          const z = zoomRef.current;
          const rect = (n: { x: number; y: number; kind: Parameters<typeof nodeRadius>[0] }) => {
            const lp = layerPos(n, z);
            const r = nodeRadius(n.kind, z);
            return { x: lp.x - r, y: lp.y - r, w: r * 2 + 1, h: r * 2 + 1 };
          };
          const others = TREE_NODES.filter((n) => n.id !== from.id);
          const next = others[nearestInDirection(rect(from), others.map(rect), dir)];
          if (!next) return false;
          padTarget.current = next.id;
          const lp = layerPos(next, z);
          const r = nodeRadius(next.kind, z) + 1;
          const x = lp.x + offRef.current.x;
          const y = lp.y + offRef.current.y;
          const shown = !(x - r < 0 || y - r < propsRef.current.insetTop || x + r >= W || y + r >= H);
          if (shown) {
            const el = hitsRef.current?.querySelector<HTMLElement>(`[data-testid="tree-node-${next.id}"]`);
            if (el) {
              padTarget.current = null;
              padFocus(el);
              return true;
            }
          }
          const o = clampOffset(centredOffset(next.id, z), z);
          offRef.current = o;
          setOff(o);
          return true;
        },
      }),
    [],
  );
  useLayoutEffect(() => {
    const id = padTarget.current;
    if (!id) return;
    const el = hitsRef.current?.querySelector<HTMLElement>(`[data-testid="tree-node-${id}"]`);
    if (el) {
      padTarget.current = null;
      padFocus(el);
    }
  });

  // the frame loop: blit the static layer, draw the animated overlays
  useEffect(() => {
    let raf = 0;
    const frame = (t: number): void => {
      raf = requestAnimationFrame(frame);
      const canvas = canvasRef.current;
      const g = canvas?.getContext('2d');
      if (!canvas || !g) return;
      const p = propsRef.current;
      const z = zoomRef.current;
      const o = dragOff.current ?? offRef.current;
      drawFrame(g, W, H, layerFor(z), {
        zoom: z,
        offX: o.x,
        offY: o.y,
        timeMs: t,
        hovered: p.hovered,
        path: p.path,
        pathAffordable: p.pathAffordable,
        matches: p.matches,
        refundTarget: p.refundTarget,
        states: p.states,
        palette,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // dragging pans without re-rendering the hit layer; it is re-culled when the drag ends
  const dragOff = useRef<{ x: number; y: number } | null>(null);
  /** Fingers on the chart (client px), for the pinch. */
  const fingers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ zoom0: number; d0: number; mid: Pt } | null>(null);
  const onPointerDown = (event: PointerEvent): void => {
    if (isTouch(event)) {
      onTouchDown(event);
      return;
    }
    if (event.button !== 0) return;
    const root = rootRef.current;
    if (!root) return;
    const scale = root.getBoundingClientRect().width / W || 1;
    const sx = event.clientX;
    const sy = event.clientY;
    const start = offRef.current;
    let dragging = false;
    const move = (e: PointerEvent): void => {
      const dx = (e.clientX - sx) / scale;
      const dy = (e.clientY - sy) / scale;
      if (!dragging && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
      if (!dragging) {
        dragging = true;
        propsRef.current.onHover(null, null);
        root.classList.add('ds-tree--dragging');
      }
      const next = clampOffset({ x: Math.round(start.x + dx), y: Math.round(start.y + dy) }, zoomRef.current);
      dragOff.current = next;
      if (hitsRef.current) hitsRef.current.style.transform = `translate(${next.x}px, ${next.y}px)`;
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      root.classList.remove('ds-tree--dragging');
      if (dragging) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        const next = dragOff.current ?? offRef.current;
        dragOff.current = null;
        setOff(next);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  /**
   * Fingers: the first pans (once it moved `TOUCH_SLOP`), a second one turns it into a pinch; the gesture ends when
   * the last finger lifts. A press that never moved is a tap: on a node it picks it (the node's click), elsewhere it
   * drops the pick.
   */
  const onTouchDown = (event: PointerEvent): void => {
    const root = rootRef.current;
    if (!root) return;
    const map = fingers.current;
    const first = map.size === 0;
    map.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const scale = (): number => root.getBoundingClientRect().width / W || 1;
    const toViewPt = (p: Pt): Pt => {
      const r = root.getBoundingClientRect();
      const s = r.width / W || 1;
      return { x: (p.x - r.left) / s, y: (p.y - r.top) / s };
    };
    const commitPan = (): void => {
      if (!dragOff.current) return;
      offRef.current = dragOff.current;
      setOff(dragOff.current);
      dragOff.current = null;
    };
    if (map.size === 2) {
      // a second finger: pinch from here (any pan so far is kept)
      commitPan();
      const [a, b] = [...map.values()] as [Pt, Pt];
      pinch.current = { zoom0: zoomRef.current, d0: distance(a, b), mid: midpoint(a, b) };
      root.classList.add('ds-tree--dragging');
      propsRef.current.onHover(null, null);
      gestureMoved.current = true;
    }
    if (!first) return;
    gestureMoved.current = false;
    const start = { x: event.clientX, y: event.clientY };
    let panFrom = { off: offRef.current, at: start };
    const tapTarget = event.target as Element | null;
    const move = (e: PointerEvent): void => {
      if (!map.has(e.pointerId)) return;
      map.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = pinch.current;
      if (p && map.size >= 2) {
        const [a, b] = [...map.values()] as [Pt, Pt];
        const mid = midpoint(a, b);
        const s = scale();
        // pan with the midpoint, then zoom about it
        const panned = clampOffset({ x: Math.round(offRef.current.x + (mid.x - p.mid.x) / s), y: Math.round(offRef.current.y + (mid.y - p.mid.y) / s) }, zoomRef.current);
        p.mid = mid;
        offRef.current = panned;
        const want = pinchZoom(p.zoom0, p.d0, distance(a, b), ZOOMS);
        if (want !== zoomRef.current) props.control.current?.zoomBy(want - zoomRef.current, toViewPt(mid));
        else setOff(panned);
        return;
      }
      if (pinch.current) return; // one finger left of a pinch: wait for it to lift
      if (!gestureMoved.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= TOUCH_SLOP) return;
      if (!gestureMoved.current) {
        gestureMoved.current = true;
        panFrom = { off: offRef.current, at: { x: e.clientX, y: e.clientY } };
        propsRef.current.onHover(null, null);
        root.classList.add('ds-tree--dragging');
      }
      const s = scale();
      const next = clampOffset({ x: Math.round(panFrom.off.x + (e.clientX - panFrom.at.x) / s), y: Math.round(panFrom.off.y + (e.clientY - panFrom.at.y) / s) }, zoomRef.current);
      dragOff.current = next;
      if (hitsRef.current) hitsRef.current.style.transform = `translate(${next.x}px, ${next.y}px)`;
    };
    const up = (e: PointerEvent): void => {
      if (!map.has(e.pointerId)) return;
      map.delete(e.pointerId);
      if (map.size > 0) return;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      root.classList.remove('ds-tree--dragging');
      pinch.current = null;
      commitPan();
      if (gestureMoved.current) {
        // (a moved finger makes no tap; this only guards a stray click of the same gesture, never the next tap)
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 50);
      } else if (e.type === 'pointerup' && !tapTarget?.closest('.ds-tree__hit')) {
        propsRef.current.onTouchBackground?.();
      }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };
  const gestureMoved = useRef(false);

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const root = rootRef.current;
    if (!root) return;
    const r = root.getBoundingClientRect();
    const scale = r.width / W || 1;
    props.control.current?.zoomBy(event.deltaY < 0 ? 1 : -1, { x: (event.clientX - r.left) / scale, y: (event.clientY - r.top) / scale });
  };

  // wheel must be a non-passive listener to prevent page zoom / scroll
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  });

  const matchSet = useMemo(() => new Set(props.matches), [props.matches]);
  // hit areas only for nodes fully on screen (and below the top bar): nothing scrollable, nothing hidden
  const visible = TREE_NODES.flatMap((node) => {
    const lp = layerPos(node, zoom);
    const r = nodeRadius(node.kind, zoom) + 1;
    const x = lp.x + off.x;
    const y = lp.y + off.y;
    if (x - r < 0 || y - r < props.insetTop || x + r >= W || y + r >= H) return [];
    return [{ node, lp, r }];
  });
  const labels = useMemo(() => placeLabels(zoom), [zoom]);

  return (
    <div
      ref={rootRef}
      class="ds-tree"
      data-testid="tree-view"
      data-zoom={zoom}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onPointerLeave={(e) => {
        if (!isTouch(e)) propsRef.current.onHover(null, null);
      }}
    >
      <canvas ref={canvasRef} class="ds-tree__canvas" width={W} height={H} data-testid="tree-canvas" />
      <div ref={hitsRef} class="ds-tree__hits" style={{ transform: `translate(${off.x}px, ${off.y}px)` }}>
        {labels.map((l) => (
          <span key={l.key} class="ds-tree__label" style={{ left: `${l.x - 40}px`, top: `${l.y - 4}px` }}>
            {l.name}
          </span>
        ))}
        {visible.map(({ node, lp, r }) => (
          <button
            key={node.id}
            type="button"
            class="ds-tree__hit"
            data-testid={`tree-node-${node.id}`}
            data-state={props.states.get(node.id) ?? 'unallocated'}
            data-kind={node.kind}
            data-match={matchSet.has(node.id) ? 'true' : undefined}
            aria-label={node.name}
            style={{ left: `${lp.x - r}px`, top: `${lp.y - r}px`, width: `${r * 2 + 1}px`, height: `${r * 2 + 1}px` }}
            onPointerEnter={(e) => {
              if (!isTouch(e)) props.onHover(node.id, e.currentTarget);
            }}
            onPointerLeave={(e) => {
              if (!isTouch(e)) props.onHover(null, null);
            }}
            onFocus={(e) => {
              if (!focusFromTouch()) props.onHover(node.id, e.currentTarget);
            }}
            onBlur={() => {
              if (!focusFromTouch()) props.onHover(null, null);
            }}
            onClick={(e) => {
              // a finger picks (however long it rested); allocating is the screen's explicit button. The keyboard's
              // Enter (detail 0) and the mouse allocate as before.
              if (clickFromTouch(e) && props.onTouchPick) props.onTouchPick(node.id, e.currentTarget);
              else props.onActivate(node.id);
            }}
          />
        ))}
      </div>
    </div>
  );
}
