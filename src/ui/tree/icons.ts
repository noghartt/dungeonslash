/**
 * Node art seam of the tree view. Until `src/render/icons` (`treeNodeIcon`) is in main the chart draws its own
 * glyphs (draw.ts `drawNode`); this returns the icon canvas when one exists, cached per node and state.
 */
import type { TreeNodeDef } from '../../sim/types';
import type { NodeState } from './model';

type Sprite = HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap;

export function treeNodeSprite(_node: TreeNodeDef, _state: NodeState): (Sprite & { width: number; height: number }) | null {
  return null;
}
