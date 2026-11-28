/** Legend of the chart: node kinds and states drawn with the chart's own glyphs. */
import { useEffect, useRef } from 'preact/hooks';
import { getTreeNode } from '../../data/tree';
import type { TreeNodeDef } from '../../sim/types';
import { Panel } from '../base';
import { drawNode, pixelLine, readPalette } from './draw';
import { ICON_ZOOM } from './model';
import type { NodeState } from './model';

/** Real nodes as samples, so the legend shows exactly the chart's art. */
const SAMPLE: Record<TreeNodeDef['kind'], TreeNodeDef> = {
  small: getTreeNode('ring_0'),
  notable: getTreeNode('bastion_of_iron'),
  keystone: getTreeNode('iron_flesh'),
  start: getTreeNode('start_hunter'),
};

const GLYPH_SIZE: Record<TreeNodeDef['kind'], number> = { small: 13, notable: 21, start: 21, keystone: 29 };

function Glyph({ kind, state, path }: { kind: TreeNodeDef['kind']; state: NodeState; path?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = path ? 17 : GLYPH_SIZE[kind];
  const c = Math.floor(size / 2);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const p = readPalette();
    g.clearRect(0, 0, size, size);
    if (path) {
      pixelLine(g, 0, c, size - 1, c, '#000', 3);
      pixelLine(g, 0, c, size - 1, c, p.ember, 1, [3, 2]);
      return;
    }
    drawNode(g, SAMPLE[kind], c, c, state, ICON_ZOOM, p);
  }, [kind, state, path]);
  return <canvas ref={ref} class="ds-tree-legend__glyph" width={size} height={size} style={{ width: `${size}px`, height: `${size}px` }} />;
}

const ROWS: { kind: TreeNodeDef['kind']; state: NodeState; label: string; path?: boolean }[] = [
  { kind: 'small', state: 'allocated', label: 'Allocated' },
  { kind: 'small', state: 'available', label: 'Within reach' },
  { kind: 'small', state: 'unallocated', label: 'Unallocated' },
  { kind: 'notable', state: 'unallocated', label: 'Notable' },
  { kind: 'keystone', state: 'unallocated', label: 'Keystone' },
  { kind: 'start', state: 'locked', label: 'Sealed origin' },
  { kind: 'small', state: 'unallocated', label: 'Path preview', path: true },
];

export function TreeLegend({ refund }: { refund: boolean }) {
  return (
    <Panel variant="dark" class="ds-tree-legend" testid="tree-legend">
      <div class="ds-tree-legend__grid">
      {ROWS.map((r) => (
        <div class="ds-tree-legend__row" key={r.label}>
          <Glyph kind={r.kind} state={r.state} path={r.path} />
          <span>{r.label}</span>
        </div>
      ))}
      </div>
      <div class="ds-tree-legend__hint">{refund ? 'Click an allocated node to forget it.' : 'Drag to pan · wheel to zoom'}</div>
    </Panel>
  );
}
