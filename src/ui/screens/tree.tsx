/**
 * Skill tree screen (GDD §8): the constellation chart (src/ui/tree), points, search, zoom, legend, refund mode
 * with Lethe Water, path allocation with confirmation. Every rule is the sim's (sim/stats, sim/run).
 *
 * Touch: a tap picks a node (its preview and tooltip stay up, the path is drawn) and the pick bar at the bottom
 * offers the explicit action — Allocate (n points) or Forget — and a close button; a tap on the picked node or on
 * the empty chart drops the pick. Pan with one finger, pinch to zoom (src/ui/tree/tree-view.tsx).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isNotImplemented } from '../../core/errors';
import { appEvents, back, game, navigate } from '../../app/game';
import { isAction } from '../../app/input/bindings';
import type { ScreenProps } from '../../app/router';
import { hero as heroSignal, run as runSignal, state as stateSignal } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { TREE_START_NODES } from '../../data/ids';
import { TREE_NODES, findTreeNode } from '../../data/tree';
import { carriedItems } from '../../sim/inventory';
import { useItem } from '../../sim/run';
import { allocateNodeIn, allocatePathIn, buildAccess, canAllocate, canRefundIn, pathToNode, runStatContext } from '../../sim/stats';
import type { FailReason, Hero, Result, StatContext, TreeNodeId } from '../../sim/types';
import { Button, Modal, Panel, hideTooltip, hintSuffix, showTooltip, viewRect } from '../base';
import { DEFAULT_ZOOM, NodeTooltip, TreeLegend, TreeView, ZOOMS, conditionalLines, nodeStates, reasonText, searchNodes, treeDelta } from '../tree';
import type { TreeViewControl } from '../tree';
import '../tree/tree.css';

const TOP_BAR = 22;
const TOOLTIP_OWNER = 'tree-node';

type Confirm = { kind: 'path'; target: TreeNodeId; path: TreeNodeId[] } | { kind: 'refund'; target: TreeNodeId; itemId: string };

const letheOf = (h: Hero) => carriedItems(h).filter((i) => i.baseId === 'lethe_water');

export function TreeScreen({ params }: ScreenProps) {
  const h = heroSignal.value;
  const r = runSignal.value;
  // no build changes in a live fight (sim/stats buildAccess): the chart stays readable, clicks only explain
  const access = buildAccess(stateSignal.value);
  const locked = !access.ok && access.reason === 'in_combat';
  const ctx: StatContext | undefined = runStatContext(stateSignal.value);
  const control = useRef<TreeViewControl | null>(null);
  const tipLeft = useRef<HTMLDivElement>(null);
  const tipRight = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [query, setQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(-1);
  const [hover, setHover] = useState<{ id: TreeNodeId; anchor: Element } | null>(null);
  /** Touch: the node a tap picked (what the pick bar acts on). */
  const [picked, setPicked] = useState<TreeNodeId | null>(null);
  const [refund, setRefund] = useState(false);
  const [legend, setLegend] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean; n: number } | null>(null);

  const states = useMemo(() => (h ? nodeStates(h) : new Map()), [h?.tree.allocated.join(','), h?.origin, h?.skillPoints]);
  const statesKey = h ? `${h.origin}|${h.tree.allocated.join(',')}` : '';
  const matches = useMemo(() => searchNodes(query), [query]);
  const lethe = h ? letheOf(h) : [];
  const letheCount = lethe.reduce((n, i) => n + i.stack, 0);

  const say = (text: string, ok = false): void => setMessage((m) => ({ text, ok, n: (m?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message?.n]);

  // hover preview: path, cost, stat delta (asked from sim/stats); a finger's pick previews the same way
  const hoverId = hover?.id ?? picked;
  const preview = useMemo(() => {
    if (!h || !hoverId) return null;
    const node = findTreeNode(hoverId);
    if (!node) return null;
    const state = states.get(hoverId) ?? 'unallocated';
    if (locked) {
      const path = state === 'allocated' ? [] : pathToNode(h, hoverId);
      return { node, state, path, cost: path.length, delta: path.length ? treeDelta(h, path, [], ctx) : [], conditional: [], action: { text: reasonText('in_combat'), ok: false } };
    }
    if (refund) {
      if (state !== 'allocated') return { node, state, path: [] as TreeNodeId[], cost: 0, delta: [], conditional: [], action: { text: 'Only allocated nodes can be forgotten.', ok: false } };
      const check = canRefundIn(stateSignal.value, hoverId);
      const action = !check.ok
        ? { text: reasonText(check.reason, check.message), ok: false }
        : letheCount === 0
          ? { text: 'Forgetting needs Lethe Water (Chapel of Ash).', ok: false }
          : { text: picked ? `Forget: drink Lethe Water (${letheCount} left).` : `Click: drink Lethe Water to forget (${letheCount} left).`, ok: true };
      return { node, state, path: [], cost: 0, delta: check.ok ? treeDelta(h, [], [hoverId], ctx) : [], conditional: check.ok ? conditionalLines([hoverId]) : [], action };
    }
    if (state === 'allocated') return { node, state, path: [], cost: 0, delta: [], conditional: [], action: null };
    const path = pathToNode(h, hoverId);
    if (path.length === 0) {
      const why = canAllocate(h, hoverId);
      return { node, state, path, cost: 0, delta: [], conditional: [], action: why.ok ? null : { text: reasonText(why.reason, why.message), ok: false } };
    }
    const cost = path.length;
    const action =
      cost > h.skillPoints
        ? { text: h.skillPoints === 0 ? 'No passive points to spend.' : `Needs ${cost} points: you have ${h.skillPoints}.`, ok: false }
        : picked
          ? { text: cost === 1 ? 'Allocate: 1 point.' : `Allocate the path: ${cost} points.`, ok: true }
          : { text: cost === 1 ? 'Click to allocate.' : `Click to allocate the path (${cost} points).`, ok: true };
    return { node, state, path, cost, delta: treeDelta(h, path, [], ctx), conditional: conditionalLines(path), action };
  }, [h, hoverId, refund, states, letheCount, r?.light, locked, picked]);

  // the path preview starts at the allocated node it grows from
  const drawnPath = useMemo(() => {
    if (!h || !preview || preview.path.length === 0) return [];
    const first = findTreeNode(preview.path[0] as TreeNodeId);
    const anchor = first?.links.find((l) => h.tree.allocated.includes(l));
    return anchor ? [anchor, ...preview.path] : preview.path;
  }, [preview, h]);

  useEffect(() => {
    const anchor = hover?.anchor ?? (picked ? (document.querySelector(`[data-testid="tree-node-${picked}"]`) ?? tipRight.current) : null);
    if (!anchor || !preview || !h) {
      hideTooltip(TOOLTIP_OWNER);
      return;
    }
    // the tooltip sits on the side of the screen away from the node, so the path preview stays visible
    const side = viewRect(anchor).x > 320 ? tipLeft.current : tipRight.current;
    showTooltip(
      side ?? anchor,
      <NodeTooltip
        node={preview.node}
        state={preview.state}
        cost={preview.cost}
        points={h.skillPoints}
        delta={preview.delta}
        conditional={preview.conditional}
        action={preview.action}
        refund={refund}
      />,
      preview.node.name,
      TOOLTIP_OWNER,
      // the tip stands at the far side of the chart: locked by the key only, with time to cross to it (ADR 0034)
      { lock: 'key', grace: 1500 },
    );
  }, [hover, preview, picked]);
  useEffect(() => () => hideTooltip(TOOLTIP_OWNER), []);

  if (!h) {
    return (
      <div class="ds-screen">
        <div class="ds-tree-empty">
          No hero.{' '}
          <Button testid="tree-back" onClick={() => back()} sound="close">
            Back
          </Button>
        </div>
      </div>
    );
  }

  const fail = (res: Result<unknown>): void => {
    if (!res.ok) say(reasonText(res.reason as FailReason, res.message));
  };

  const activate = (id: TreeNodeId): void => {
    const state = states.get(id) ?? 'unallocated';

    if (refund) {
      if (state !== 'allocated') return say('Only allocated nodes can be forgotten.');
      const check = canRefundIn(stateSignal.peek(), id);
      if (!check.ok) {
        uiSound('error');
        return fail(check);
      }
      const item = letheOf(h)[0];
      if (!item) {
        uiSound('error');
        return say('Forgetting needs Lethe Water. The Chapel of Ash sells it.');
      }
      setConfirm({ kind: 'refund', target: id, itemId: item.id });
      return;
    }
    if (state === 'allocated') return;
    const path = pathToNode(h, id);
    if (path.length > 1 && path.length <= h.skillPoints && buildAccess(stateSignal.peek()).ok) {
      setConfirm({ kind: 'path', target: id, path });
      return;
    }
    // one step, or a refusal: let the sim decide (a failed Result changes nothing and sounds the error)
    // (in a fight the sim refuses with in_combat)
    const res = path.length > 1 ? game.act((s) => allocatePathIn(s, id), 'allocatePath') : game.act((s) => allocateNodeIn(s, id), 'allocateNode');
    if (res.ok) {
      uiSound('equip');
      say(`${findTreeNode(id)?.name ?? id} allocated.`, true);
    } else fail(res);
  };

  const runConfirm = (): void => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    if (c.kind === 'path') {
      const res = game.act((s) => allocatePathIn(s, c.target), 'allocatePath');
      if (res.ok) {
        uiSound('equip');
        say(`${res.value.allocated.length} nodes allocated.`, true);
      } else fail(res);
      return;
    }
    try {
      const res = game.act((s) => useItem(s, c.itemId, { nodeId: c.target }), 'useItem');
      if (res.ok) {
        if (res.value.length) appEvents.emit('run', res.value);
        uiSound('drop');
        say(`${findTreeNode(c.target)?.name ?? c.target} is forgotten.`, true);
      } else fail(res);
    } catch (error) {
      say(isNotImplemented(error) ? 'Lethe Water cannot be drunk yet (the expedition rules are not in place).' : 'Something went wrong.');
    }
  };

  const onSearchKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' && matches.length > 0) {
      const i = (matchIndex + 1) % matches.length;
      setMatchIndex(i);
      control.current?.centerOn(matches[i] as TreeNodeId);
    } else if (e.key === 'Escape') {
      setQuery('');
      setMatchIndex(-1);
      (e.currentTarget as HTMLInputElement).blur();
    }
    e.stopPropagation();
  };

  const focus = params['focus'] && findTreeNode(params['focus']) ? params['focus'] : TREE_START_NODES[h.origin];
  const allocatedCount = h.tree.allocated.length;
  const confirmNode = confirm ? findTreeNode(confirm.target) : undefined;

  return (
    <div class="ds-screen ds-tree-screen" data-testid="tree-screen" onKeyDown={(e) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || e.defaultPrevented) return;
      if (isAction(e, 'zoomIn')) control.current?.zoomBy(1);
      else if (isAction(e, 'zoomOut')) control.current?.zoomBy(-1);
    }}>
      <TreeView
        states={states}
        statesKey={statesKey}
        matches={matches}
        hovered={hoverId}
        path={refund && !locked ? [] : drawnPath}
        pathAffordable={!locked && !!preview && preview.cost <= h.skillPoints}
        refundTarget={refund && !locked && preview?.state === 'allocated' ? hoverId : null}
        initialFocus={focus}
        insetTop={TOP_BAR}
        control={control}
        onZoomChange={setZoom}
        onHover={(id, anchor) => setHover(id && anchor ? { id, anchor } : null)}
        onActivate={activate}
        onTouchPick={(id) => {
          setHover(null);
          setPicked(picked === id ? null : id);
        }}
        onTouchBackground={() => setPicked(null)}
      />
      <header class="ds-tree-bar" data-testid="tree-bar">
        <span class="ds-heading ds-tree-bar__title">Constellation of Flesh</span>
        <span class={`ds-tree-bar__points ${h.skillPoints > 0 ? 'ds-tree-bar__points--some' : ''}`} data-testid="tree-points" data-points={h.skillPoints}>
          {h.skillPoints} point{h.skillPoints === 1 ? '' : 's'}
        </span>
        <span class="ds-label ds-tree-bar__count" data-testid="tree-allocated">
          {allocatedCount - 1}/{TREE_NODES.length - 4} nodes
        </span>
        <span class="ds-grow" />
        <input
          class="ds-input ds-tree-bar__search"
          data-testid="tree-search"
          type="search"
          placeholder="Search nodes, stats…"
          value={query}
          onInput={(e) => {
            setQuery((e.currentTarget as HTMLInputElement).value);
            setMatchIndex(-1);
          }}
          onKeyDown={onSearchKey}
        />
        <span
          class="ds-label ds-tree-bar__matches"
          data-testid="tree-search-count"
          data-count={matches.length}
          role={matches.length > 1 ? 'button' : undefined}
          // the Enter key's "next match" for a finger (or a mouse): a tap on the count
          onClick={() => {
            if (matches.length < 2) return;
            const i = (matchIndex + 1) % matches.length;
            setMatchIndex(i);
            control.current?.centerOn(matches[i] as TreeNodeId);
          }}
        >
          {query ? `${matches.length} found${matches.length > 1 ? ' · ⏎ next' : ''}` : ''}
        </span>
        {locked && (
          <span class="ds-tree-bar__locked" data-testid="tree-locked" title={reasonText('in_combat')}>
            Locked
          </span>
        )}
        <Button testid="tree-refund" size="small" disabled={locked} selected={refund && !locked} onClick={() => setRefund(!refund)} title="Forget allocated nodes with Lethe Water">
          Forget ×{letheCount}
        </Button>
        <Button testid="tree-zoom-out" size="small" disabled={zoom <= 0} onClick={() => control.current?.zoomBy(-1)} title={`Zoom out${hintSuffix('zoomOut')}`}>
          −
        </Button>
        <Button testid="tree-zoom-in" size="small" disabled={zoom >= ZOOMS.length - 1} onClick={() => control.current?.zoomBy(1)} title={`Zoom in${hintSuffix('zoomIn')}`}>
          +
        </Button>
        <Button testid="tree-legend-toggle" size="small" selected={legend} onClick={() => setLegend(!legend)} title="Show / hide the legend">
          ?
        </Button>
        <Button testid="tree-center" size="small" onClick={() => control.current?.centerOn(TREE_START_NODES[h.origin])} title="Centre on your origin">
          ◎
        </Button>
        <Button testid="tree-character" size="small" onClick={() => navigate('character', { tab: 'sheet' })}>
          Hero
        </Button>
        <Button testid="tree-back" size="small" sound="close" onClick={() => back()}>
          Back
        </Button>
      </header>
      <div ref={tipLeft} class="ds-tree-tipanchor ds-tree-tipanchor--left" />
      <div ref={tipRight} class="ds-tree-tipanchor ds-tree-tipanchor--right" />
      {legend && <TreeLegend refund={refund} />}
      {picked && preview && (
        <div class="ds-tree-pick ds-panel ds-panel--dark" data-testid="tree-pick" data-node={picked} data-state={preview.state}>
          <span class="ds-heading ds-tree-pick__name">{preview.node.name}</span>
          {preview.state === 'allocated' && !refund ? (
            <span class="ds-label ds-tree-pick__done">Allocated</span>
          ) : (
            <Button
              testid="tree-pick-allocate"
              size="small"
              variant={refund ? 'danger' : 'primary'}
              disabled={locked || !preview.action?.ok}
              sound={null}
              onClick={() => activate(picked)}
            >
              {refund ? 'Forget' : preview.cost > 1 ? `Allocate ${preview.cost} pts` : 'Allocate'}
            </Button>
          )}
          <Button testid="tree-pick-close" size="small" variant="ghost" sound="close" onClick={() => setPicked(null)} title="Drop the pick">
            x
          </Button>
        </div>
      )}
      {message && (
        <Panel variant={message.ok ? 'dark' : 'blood'} class="ds-tree-message" testid="tree-message" key={message.n}>
          {message.text}
        </Panel>
      )}
      <Modal
        open={confirm !== null}
        testid="tree-confirm"
        width={220}
        title={confirm?.kind === 'refund' ? 'Drink Lethe Water?' : 'Allocate the path?'}
        variant={confirm?.kind === 'refund' ? 'blood' : 'default'}
        onClose={() => setConfirm(null)}
        footer={
          <>
            <Button testid="tree-confirm-no" sound="close" onClick={() => setConfirm(null)}>
              Not yet
            </Button>
            <Button testid="tree-confirm-yes" variant="primary" onClick={runConfirm}>
              {confirm?.kind === 'refund' ? 'Forget' : 'Allocate'}
            </Button>
          </>
        }
      >
        {confirm?.kind === 'path' && (
          <div class="ds-tree-confirm">
            <p>
              Spend <b class="ds-gold">{confirm.path.length} points</b> to reach <b>{confirmNode?.name}</b>?
            </p>
            <ul class="ds-tree-confirm__path">
              {confirm.path.map((id) => (
                <li key={id}>{findTreeNode(id)?.name ?? id}</li>
              ))}
            </ul>
          </div>
        )}
        {confirm?.kind === 'refund' && (
          <p class="ds-tree-confirm">
            The water takes <b>{confirmNode?.name}</b> from your memory and gives the point back. One flask is spent.
          </p>
        )}
      </Modal>
    </div>
  );
}
