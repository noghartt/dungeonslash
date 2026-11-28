/**
 * The passive tree chart: a 640×360 canvas (static layer cached per zoom and allocation, animated bits drawn per
 * frame) plus an invisible, hit-testable button per visible node (`tree-node-<id>`, for the mouse, the keyboard
 * and e2e scenarios). Pan by dragging, zoom with the wheel or the controller.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { VIEW_H, VIEW_W } from '../../data/ids';
import { TREE_NODES, findTreeNode } from '../../data/tree';
import type { TreeNodeId } from '../../sim/types';
import { drawFrame, readPalette, renderStaticLayer } from './draw';
import type { StaticLayer, TreePalette } from './draw';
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
      setZoom(to);
      setOff(next);
      propsRef.current.onZoomChange?.(to);
    },
    centerOn(id) {
      setOff(clampOffset(centredOffset(id, zoomRef.current), zoomRef.current));
    },
  };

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
  const onPointerDown = (event: PointerEvent): void => {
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
      onPointerLeave={() => propsRef.current.onHover(null, null)}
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
            onPointerEnter={(e) => props.onHover(node.id, e.currentTarget)}
            onPointerLeave={() => props.onHover(null, null)}
            onFocus={(e) => props.onHover(node.id, e.currentTarget)}
            onBlur={() => props.onHover(null, null)}
            onClick={() => props.onActivate(node.id)}
          />
        ))}
      </div>
    </div>
  );
}
