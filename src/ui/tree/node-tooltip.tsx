/** Tooltip body of a tree node: kind, modifier lines, keystone rule, flavour, cost and the stat-delta preview. */
import type { TreeNodeDef } from '../../sim/types';
import { kindLabel, nodeText } from './model';
import type { DeltaLine, NodeState } from './model';
import { LinkedText, Term } from '../base';

export interface NodeTooltipProps {
  node: TreeNodeDef;
  state: NodeState;
  /** Points the path to it costs (0 = allocated / unreachable). */
  cost: number;
  points: number;
  /** Stat changes if allocated (or refunded in refund mode). */
  delta: DeltaLine[];
  /** Conditional lines that apply only in some situations (never in the delta). */
  conditional: string[];
  /** Status line: what a click does or why it cannot. */
  action: { text: string; ok: boolean } | null;
  refund: boolean;
}

const STATE_LABEL: Record<NodeState, string> = {
  allocated: 'Allocated',
  available: 'Available',
  unallocated: 'Unallocated',
  locked: 'Sealed',
};

export function NodeTooltip({ node, state, cost, points, delta, conditional, action, refund }: NodeTooltipProps) {
  const text = nodeText(node);
  return (
    <div class={`ds-tree-tip ds-tree-tip--${node.kind}`} data-testid="tree-tooltip" data-node={node.id}>
      <div class="ds-tree-tip__kind ds-caps">
        <span>{node.kind === 'keystone' ? <Term id="keystone" class="ds-term--quiet" label={kindLabel(node)} /> : kindLabel(node)}</span>
        <span class={`ds-tree-tip__state ds-tree-tip__state--${state}`}>{STATE_LABEL[state]}</span>
      </div>
      {text.rule && (
        <div class="ds-tree-tip__rule">
          <LinkedText text={text.rule} />
        </div>
      )}
      {text.lines.length > 0 && (
        <ul class="ds-tree-tip__mods">
          {text.lines.map((l) => (
            <li key={l}>
              <LinkedText text={l} />
            </li>
          ))}
        </ul>
      )}
      {text.flavour && <div class="ds-tree-tip__flavour">{text.flavour}</div>}
      {(delta.length > 0 || conditional.length > 0) && (
        <div class="ds-tree-tip__delta" data-testid="tree-tooltip-delta">
          <div class="ds-label">{refund ? 'If forgotten' : cost > 1 ? `With the path (${cost} nodes)` : 'If allocated'}</div>
          {delta.map((d) => (
            <div key={d.key} class={d.delta > 0 ? 'ds-tree-tip__up' : 'ds-tree-tip__down'} data-stat={d.key}>
              <LinkedText text={d.text} />
            </div>
          ))}
          {conditional.map((c) => (
            <div key={c} class="ds-tree-tip__cond">
              <LinkedText text={c} />
            </div>
          ))}
        </div>
      )}
      {!refund && cost > 0 && (
        <div class={`ds-tree-tip__cost ${cost > points ? 'ds-blood' : 'ds-gold'}`} data-testid="tree-tooltip-cost">
          {cost} point{cost === 1 ? '' : 's'} · you have {points}
        </div>
      )}
      {action && <div class={`ds-tree-tip__action ${action.ok ? '' : 'ds-blood'}`}>{action.text}</div>}
    </div>
  );
}
