/** Legend of the chart: node kinds and states drawn with the chart's own glyphs. */
import { useEffect, useRef } from 'preact/hooks';
import type { TreeNodeDef } from '../../sim/types';
import { drawNode, pixelLine, readPalette } from './draw';
import type { NodeState } from './model';

const SAMPLE: Record<TreeNodeDef['kind'], TreeNodeDef> = {
  small: { id: 'legend_small', kind: 'small', name: '', description: '', x: 0, y: 0, links: [], bonus: { modifiers: [{ target: 'STR', kind: 'flat', value: 2 }] } },
  notable: { id: 'legend_notable', kind: 'notable', name: '', description: '', x: 0, y: 0, links: [], bonus: {} },
  keystone: { id: 'legend_keystone', kind: 'keystone', name: '', description: '', x: 0, y: 0, links: [], bonus: {} },
  start: { id: 'legend_start', kind: 'start', name: '', description: '', x: 0, y: 0, links: [], bonus: {} },
};

function Glyph({ kind, state, path }: { kind: TreeNodeDef['kind']; state: NodeState; path?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const p = readPalette();
    g.clearRect(0, 0, 17, 17);
    if (path) {
      pixelLine(g, 0, 8, 16, 8, '#000', 3);
      pixelLine(g, 0, 8, 16, 8, p.ember, 1, [3, 2]);
      return;
    }
    drawNode(g, SAMPLE[kind], 8, 8, state, 1, p);
  }, [kind, state, path]);
  return <canvas ref={ref} class="ds-tree-legend__glyph" width={17} height={17} />;
}

const ROWS: { kind: TreeNodeDef['kind']; state: NodeState; label: string; path?: boolean }[] = [
  { kind: 'small', state: 'allocated', label: 'Allocated' },
  { kind: 'small', state: 'available', label: 'Within reach' },
  { kind: 'small', state: 'unallocated', label: 'Unallocated' },
  { kind: 'notable', state: 'unallocated', label: 'Notable' },
  { kind: 'keystone', state: 'unallocated', label: 'Keystone' },
  { kind: 'start', state: 'locked', label: 'Sealed origin' },
  { kind: 'small', state: 'unallocated', label: 'Path to hover', path: true },
];

export function TreeLegend({ refund }: { refund: boolean }) {
  return (
    <aside class="ds-tree-legend" data-testid="tree-legend">
      {ROWS.map((r) => (
        <div class="ds-tree-legend__row" key={r.label}>
          <Glyph kind={r.kind} state={r.state} path={r.path} />
          <span>{r.label}</span>
        </div>
      ))}
      <div class="ds-tree-legend__hint">{refund ? 'Click an allocated node to forget it.' : 'Drag to pan · wheel to zoom'}</div>
    </aside>
  );
}
