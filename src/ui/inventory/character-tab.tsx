/**
 * The "Gear" tab of the character screen (collected by ui-character through an eager `import.meta.glob` of
 * `../<area>/character-tab.tsx`): the paper doll and everything carried, plus the bonds the gear forms (tag
 * synergies and set pieces, from sim/items `equipmentSynergies`). Rendered in a 628×316 box, no props.
 */
import { hero } from '../../app/store';
import { TAGS } from '../../data/ids';
import { getItemBase } from '../../data/items';
import { SET_DEFS, SYNERGIES } from '../../data/sets';
import { equipmentSynergies } from '../../sim/items';
import { modality } from '../../app/input/modality';
import { hintText, inputKind } from '../base';
import { InventoryPanel, Well } from './panel';

function Bonds() {
  const h = hero.value;
  if (!h) return null;
  const syn = equipmentSynergies(h.inventory.equipment);
  const tags = TAGS.filter((t) => syn.tagCounts[t] > 0);
  const sets = SET_DEFS.filter((s) => syn.setCounts[s.id] > 0);
  return (
    <div class="inv-bonds" data-testid="gear-bonds">
      <Well label="Tags worn">
        <div class="inv-tip__tags">
          {tags.length ? (
            tags.map((t) => {
              const next = SYNERGIES.find((x) => x.tag === t)?.thresholds.find((th) => th.count > syn.tagCounts[t]);
              return (
                <span key={t} class={`inv-tag inv-tag--${t}`} title={next ? `${next.count} for: ${next.description}` : 'all thresholds reached'} data-testid={`gear-tag-${t}`}>
                  {t} {syn.tagCounts[t]}
                  {next ? `/${next.count}` : ''}
                </span>
              );
            })
          ) : (
            <span class="ds-dim">No tagged gear.</span>
          )}
        </div>
      </Well>
      <Well label="Active synergies">
        <div class="inv-tip__lines inv-tip__syn" data-testid="gear-synergies">
          {syn.active.length ? syn.active.map((a) => <div key={a.source.id}>{`${a.source.label}: ${a.description}`}</div>) : <div class="ds-dim">None yet: wear two pieces that share a tag.</div>}
        </div>
      </Well>
      {sets.map((set) => (
        <Well key={set.id} label={set.name} extra={`${syn.setCounts[set.id]}/${set.pieces.length}`}>
          <div class="inv-tip__set-pieces">
            {set.pieces.map((p) => (
              <span key={p} class={Object.values(h.inventory.equipment).some((i) => i?.baseId === p) ? 'inv-on' : 'inv-off'}>
                {getItemBase(p).name}
              </span>
            ))}
          </div>
        </Well>
      ))}
    </div>
  );
}

function GearTab() {
  return (
    <div class="inv-gear-tab" data-testid="character-gear">
      <div class="inv-gear-tab__cols">
        <InventoryPanel bare />
        <Bonds />
      </div>
      <div class="inv-gear-tab__help">
        {inputKind.value === 'touch'
          ? 'Drag to equip or swap · tap for details · hold for more (rotate, send away, split)'
          : modality.value === 'pad'
            ? `${hintText('confirm')} picks up and puts down · ${hintText('rotate')} rotates · ${hintText('back')} puts back · ${hintText('itemMenu')} for more`
            : `Drag to equip or swap · ${hintText('rotate') || 'the menu'} rotates · double click sends it away · right click for more · ${hintText('compare') || 'the menu'} compares`}
      </div>
    </div>
  );
}

export const characterTab = { id: 'gear', label: 'Gear', order: 10, Component: GearTab };
