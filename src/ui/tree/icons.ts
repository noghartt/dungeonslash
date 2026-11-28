/**
 * Node art of the tree view: `treeNodeIcon` from the icon seam (src/render/icons; small 12, notable / start 20,
 * keystone 28 px). The icons are drawn 1:1 at the zoom levels where they fit between neighbours (≥ ICON_ZOOM);
 * further out the chart draws its own small glyphs (draw.ts `drawNode`).
 */
import { treeNodeIcon } from '../../render/icons';
import type { TreeNodeDef } from '../../sim/types';
import type { NodeState } from './model';

const SEAM_STATE: Record<NodeState, 'locked' | 'available' | 'allocated'> = {
  allocated: 'allocated',
  available: 'available',
  unallocated: 'locked',
  locked: 'locked',
};

export function treeNodeSprite(node: TreeNodeDef, state: NodeState): HTMLCanvasElement {
  return treeNodeIcon(node, SEAM_STATE[state]);
}
