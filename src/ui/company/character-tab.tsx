/**
 * The "Company" tab of the character screen (post-MVP hirelings, ADR 0030; collected by src/ui/screens/character.tsx
 * through its glob of `../<area>/character-tab.tsx`). One 628×316 box, three columns:
 *
 *   the line (formation, front rank on top; reorder with the arrows)  |  whoever is selected, read-only (body, kit,
 *   skills, record) with Hire / Dismiss / field care  |  for hire at the Gate (in Gravenhold) or field care (in a run)
 *
 * State changes go through sim/party inside `game.act`; nothing here knows a rule.
 *
 * Test ids: company-tab (data-members / -can-reorder / -in-run), company-line, company-row-<id> (data-rank;
 * `hero` for the hero's row), company-up-<id>, company-down-<id>, company-wages, company-gold, company-detail
 * (data-id / -kind), company-answer (data-rooms / -elite / -boss), company-part-<part>, company-kit-<baseId>,
 * company-skill-<id>, company-hire, company-dismiss
 * (+ company-dismiss-confirm), company-roster, company-offer-<id> (data-fee / -class), company-hire-<id>,
 * company-care, company-treat-<baseId>, company-message.
 */
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { appEvents, game } from '../../app/game';
import { state as stateSignal } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { HIRELINGS_MAX, HIRELING_STRESS_MAX } from '../../data/ids';
import { getItemBase } from '../../data/items';
import { uiIcon } from '../../render/icons';
import { companyRoster, dismiss, findHireling, hire, hireFee, hirelingTreatments, setFormation, treatHireling } from '../../sim/party';
import type { Hireling } from '../../sim/types';
import { Bar, Button, Icon, LinkedText, Term, Tooltip } from '../base';
import { hirelingTermId } from '../../data/glossary';
import type { CharacterTabDef } from '../character/tabs';
import { ItemArt } from '../inventory/item-tile';
import { companyModel, detailOf, movedOrder } from './model';
import type { CompanyModel, HirelingCard, LineRow } from './model';
import { HirelingPortrait } from './portrait';
import './company.css';

/** Who the detail column shows: a member, an offer, or nobody yet (ids, never objects: every commit replaces them). */
const selected = signal<string | null>(null);
const confirmDismiss = signal<string | null>(null);
const message = signal<{ text: string; ok: boolean } | null>(null);

function say(text: string, ok: boolean): void {
  message.value = { text, ok };
}

function StressBar({ card, width }: { card: HirelingCard; width: number }) {
  return <Bar kind="stress" size="thin" value={card.stress} max={HIRELING_STRESS_MAX} width={width} title={`Stress ${card.stress}/${HIRELING_STRESS_MAX}: at ${HIRELING_STRESS_MAX} the nerve breaks and they are gone after the fight`} />;
}

function Line({ model, heroName }: { model: CompanyModel; heroName: string }) {
  const order = model.line.map((r) => r.id);
  const move = (index: number, dir: -1 | 1): void => {
    const next = movedOrder(order, index, dir);
    if (!next) return;
    const r = game.act((s) => setFormation(s, next), 'setFormation');
    if (r.ok) uiSound('drop');
    else say(r.message ?? 'The line stands as it marched in.', false);
  };
  const arrows = (row: LineRow, index: number) => (
    <span class="co-row__moves">
      <Button testid={`company-up-${row.id}`} size="small" disabled={!model.canReorder || index === 0} title="One rank toward the front" sound={null} onClick={() => move(index, -1)}>
        <Icon source={uiIcon('arrow_up')} />
      </Button>
      <Button testid={`company-down-${row.id}`} size="small" disabled={!model.canReorder || index === order.length - 1} title="One rank toward the back" sound={null} onClick={() => move(index, 1)}>
        <Icon source={uiIcon('arrow_down')} />
      </Button>
    </span>
  );
  return (
    <section class="co-col co-line" data-testid="company-line">
      <div class="ds-sheet-group__title">The line</div>
      <div class="co-line__hint ds-dim">Front rank on top. Blows meant for the front fall on whoever stands there.</div>
      <div class="co-rows">
        {model.line.map((row, index) =>
          row.kind === 'hero' ? (
            <div key={row.id} class="co-row co-row--hero" data-testid="company-row-hero" data-rank={row.rank}>
              <span class="co-row__rank">{row.rank}</span>
              <div class="co-row__main">
                <div class="co-row__name ds-gold">{heroName}</div>
                <div class="ds-dim">
                  {row.rank >= 3 ? 'You: melee from here reaches past two ranks (weaker).' : row.rank === 1 ? 'You hold the front.' : 'You, behind the front rank.'}
                </div>
              </div>
              {model.members.length > 0 && arrows(row, index)}
            </div>
          ) : (
            <div
              key={row.id}
              class={`co-row ${selected.value === row.id ? 'co-row--selected' : ''}`}
              data-testid={`company-row-${row.id}`}
              data-rank={row.rank}
              data-class={row.card.classId}
            >
              <span class="co-row__rank">{row.rank}</span>
              <button
                type="button"
                class="co-row__pick"
                data-testid={`company-pick-${row.id}`}
                aria-label={`${row.card.name}, ${row.card.className}`}
                onClick={() => {
                  uiSound('click');
                  selected.value = row.id;
                  confirmDismiss.value = null;
                }}
              >
                <HirelingPortrait card={row.card} size={32} />
                <span class="co-row__main">
                  <span class="co-row__name">
                    {row.card.name} <span class="ds-dim">{row.card.className} {row.card.level}</span>
                  </span>
                  <Bar kind="hp" value={row.card.hp} max={row.card.maxHp} label={`${row.card.hp}/${row.card.maxHp}`} width={86} />
                  <StressBar card={row.card} width={86} />
                </span>
              </button>
              {arrows(row, index)}
            </div>
          ),
        )}
        {Array.from({ length: Math.max(0, HIRELINGS_MAX - model.members.length) }, (_, i) => (
          <div key={`empty${i}`} class="co-row co-row--empty">
            <span class="co-row__rank">·</span>
            <span class="ds-dim">{model.inRun ? 'An empty place in the line.' : 'An empty place: someone at the Gate would take it.'}</span>
          </div>
        ))}
      </div>
      <div class="co-line__foot">
        <span class="ds-label">{model.canReorder ? 'The line can be re-ordered now' : model.members.length === 0 ? 'You march alone' : 'The line stands until a rest or the next level'}</span>
        <div class="ds-row ds-between">
          <span data-testid="company-wages" data-value={model.wages} class={model.unpaid.length > 0 ? 'ds-blood' : ''}>
            Wages per expedition: {model.wages}g
          </span>
          <span data-testid="company-gold" data-value={model.gold} class="ds-gold">
            {model.gold}g
          </span>
        </div>
        {model.unpaid.length > 0 && (
          <div class="ds-blood" data-testid="company-unpaid">
            Unpaid, {model.unpaid.join(' and ')} will leave when you march.
          </div>
        )}
      </div>
    </section>
  );
}

function Detail({ h, rank, offer, model }: { h: Hireling; rank: number; offer: { fee: number; problem: string | null } | null; model: CompanyModel }) {
  const run = stateSignal.value.run;
  const d = detailOf(h, rank, run ? { dungeon: run.dungeon, depth: run.depth } : undefined);
  const doHire = (): void => {
    const r = game.act((s) => hire(s, h.id), 'hire');
    if (r.ok) {
      uiSound('purchase');
      say(`${h.name} signs. ${d.card.className}s stand ${d.card.line === 'front' ? 'in front of you' : 'behind you'} unless you say otherwise.`, true);
    } else say(r.message ?? 'They will not sign.', false);
  };
  const doDismiss = (): void => {
    if (confirmDismiss.value !== h.id) {
      confirmDismiss.value = h.id;
      return;
    }
    const r = game.act((s) => dismiss(s, h.id), 'dismiss');
    confirmDismiss.value = null;
    if (r.ok) {
      uiSound('sell');
      selected.value = null;
      say(`${h.name} takes their leave.`, true);
    } else say(r.message ?? 'Not now.', false);
  };
  return (
    <section class="co-col co-detail" data-testid="company-detail" data-id={h.id} data-kind={offer ? 'offer' : 'member'}>
      <div class="co-detail__head">
        <HirelingPortrait card={d.card} size={48} frame />
        <div class="co-detail__who">
          <span class="ds-heading co-detail__name">{h.name}</span>
          <span class="ds-label">
            <Term id={hirelingTermId(d.card.classId)} class="ds-term--quiet">
              {d.card.className}
            </Term>{' '}
            · level {h.level} · <Term id="ranks" class="ds-term--quiet" label={d.card.line === 'front' ? 'front line' : 'back line'} />
          </span>
          {offer ? (
            <span class="ds-gold" data-testid="company-terms">
              {offer.fee}g to sign · {d.card.wage}g an expedition
            </span>
          ) : (
            <>
              <Bar kind="xp" size="thin" value={d.xp} max={d.xpToNext} width={140} title={`${d.xp}/${d.xpToNext} XP`} />
              <span class="ds-dim">
                {d.expeditions} expedition{d.expeditions === 1 ? '' : 's'} · {d.kills} kill{d.kills === 1 ? '' : 's'} · wage {d.card.wage}g
              </span>
            </>
          )}
          {/* the price that is not gold, said before signing: what the dungeon answers this hireling with */}
          <Tooltip
            title="The dungeon answers numbers"
            content={
              <span class="ds-dim">
                While {h.name} stands in a fight, every enemy takes {d.answer.rooms}% more to bring down (elites {d.answer.elite}%, bosses {d.answer.boss}%{run ? ', on this level' : ''}). A second and a third hireling add less; one who has fallen adds nothing; a hireling out of their depth draws less.
              </span>
            }
          >
            <span class="co-detail__answer" data-testid="company-answer" data-rooms={d.answer.rooms} data-elite={d.answer.elite} data-boss={d.answer.boss} tabIndex={0}>
              Enemies +{d.answer.rooms}% tougher · bosses +{d.answer.boss}%
            </span>
          </Tooltip>
        </div>
      </div>
      <p class="co-detail__text">{d.description}</p>
      <p class="co-detail__role ds-dim">
        <LinkedText text={d.role} />
      </p>
      <div class="co-detail__grid">
        <div class="co-detail__body">
          <div class="ds-sheet-group__title">
            <Term id="body_parts" class="ds-term--quiet" label="Body" />
          </div>
          {d.parts.map((p) => (
            <div key={p.id} class="co-part" data-testid={`company-part-${p.id}`} data-hp={p.hp} data-max={p.max} data-condition={p.condition}>
              <span class="co-part__label">{p.label}</span>
              <Bar kind="hp" value={Math.min(p.hp, p.max)} max={p.max} label={p.condition === 'ok' ? true : p.condition} width={62} color={p.condition === 'severed' ? 'var(--ds-part-severed)' : undefined} />
              <span class="co-part__armor" title="Armour">
                ⛨{p.armor}
              </span>
            </div>
          ))}
          <div class="co-part" data-testid="company-stress" data-value={d.card.stress}>
            <span class="co-part__label">
              <Term id="stress" class="ds-term--quiet" label="Stress" />
            </span>
            <Bar kind="stress" value={d.card.stress} max={HIRELING_STRESS_MAX} label={`${d.card.stress}/${HIRELING_STRESS_MAX}`} width={62} />
          </div>
        </div>
        <div class="co-detail__side">
          <div class="ds-sheet-group__title">Kit (theirs)</div>
          <div class="co-kit">
            {d.kit.map((baseId) => {
              const base = getItemBase(baseId);
              return (
                <Tooltip key={baseId} title={base.name} content={<span class="ds-dim">{base.description} Their own: it cannot be taken, and it is lost with them.</span>}>
                  <span class="co-kit__item" data-testid={`company-kit-${baseId}`} tabIndex={0}>
                    <ItemArt item={{ baseId, rarity: 'common' }} scale={Math.min(1, 24 / Math.max(base.size.w * 24, base.size.h * 24))} />
                  </span>
                </Tooltip>
              );
            })}
          </div>
          <div class="co-stats">
            {d.stats.map((s) => (
              <span key={s.label} class="co-stat">
                <span class="ds-dim">{s.label}</span> {s.value}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div class="ds-sheet-group__title">What they do</div>
      <div class="co-skills">
        {d.skills.map((s) => (
          <div key={s.id} class="co-skill" data-testid={`company-skill-${s.id}`}>
            <span class="ds-gold">{s.name}</span> <span class="ds-dim">{s.text}</span>
          </div>
        ))}
      </div>
      <div class="co-detail__actions">
        {offer ? (
          <Button testid="company-hire" variant="primary" disabled={offer.problem !== null} title={offer.problem ?? `Pay ${offer.fee} gold: ${h.name} joins your company`} sound={null} onClick={doHire}>
            Hire · {offer.fee}g
          </Button>
        ) : (
          <Button
            testid={confirmDismiss.value === h.id ? 'company-dismiss-confirm' : 'company-dismiss'}
            variant="danger"
            size="small"
            disabled={model.inRun}
            title={model.inRun ? 'Nobody is paid off in the dark' : 'Let them go: nothing is refunded'}
            sound={null}
            onClick={doDismiss}
          >
            {confirmDismiss.value === h.id ? `Dismiss ${h.name} for good?` : 'Dismiss'}
          </Button>
        )}
        {offer?.problem && <span class="ds-blood">{offer.problem}</span>}
      </div>
    </section>
  );
}

function Roster({ model }: { model: CompanyModel }) {
  return (
    <section class="co-col co-roster" data-testid="company-roster" data-count={model.offers.length}>
      <div class="ds-sheet-group__title">For hire at the Gate</div>
      <div class="co-line__hint ds-dim">New faces after every expedition. A fee to sign, a wage each time you march, a ration at every meal — and every hireling makes the enemies of a fight tougher.</div>
      {model.offers.length === 0 && <div class="ds-dim co-roster__none">Nobody is waiting by the Gravedigger's fire tonight.</div>}
      {model.offers.map(({ card, fee, problem }) => (
        <div key={card.id} class={`co-offer ${selected.value === card.id ? 'co-offer--selected' : ''}`} data-testid={`company-offer-${card.id}`} data-fee={fee} data-class={card.classId}>
          <button
            type="button"
            class="co-offer__pick"
            data-testid={`company-pick-${card.id}`}
            aria-label={`${card.name}, ${card.className}`}
            onClick={() => {
              uiSound('click');
              selected.value = card.id;
            }}
          >
            <HirelingPortrait card={card} size={32} />
            <span class="co-row__main">
              <span class="co-row__name">{card.name}</span>
              <span class="ds-dim">
                {card.className} {card.level} · {card.line}
              </span>
              <span class="ds-gold">
                {fee}g · wage {card.wage}g
              </span>
            </span>
          </button>
          <Button
            testid={`company-hire-${card.id}`}
            size="small"
            variant="primary"
            disabled={problem !== null}
            title={problem ?? `Hire ${card.name} for ${fee} gold`}
            sound={null}
            onClick={() => {
              const r = game.act((s) => hire(s, card.id), 'hire');
              if (r.ok) {
                uiSound('purchase');
                selected.value = card.id;
                say(`${card.name} signs for ${fee} gold.`, true);
              } else say(r.message ?? 'They will not sign.', false);
            }}
          >
            Hire
          </Button>
        </div>
      ))}
    </section>
  );
}

function Care({ model }: { model: CompanyModel }) {
  const s = stateSignal.value;
  const id = selected.value;
  const h = id ? findHireling(s, id) : undefined;
  const treatments = h ? hirelingTreatments(s, h.id) : [];
  return (
    <section class="co-col co-roster" data-testid="company-care">
      <div class="ds-sheet-group__title">Field care</div>
      <div class="co-line__hint ds-dim">Hirelings are signed in Gravenhold. Down here they eat your rations and take what you give them; what a rest cannot mend, a vial or a kit of yours can.</div>
      {model.members.length === 0 && <div class="ds-dim co-roster__none">You march alone.</div>}
      {h && treatments.length === 0 && <div class="ds-dim co-roster__none">Nothing you carry would help {h.name} now.</div>}
      {h &&
        treatments.map((t) => (
          <div key={t.baseId} class="co-offer">
            <span class="co-row__main">
              <span class="co-row__name">
                {t.name} <span class="ds-dim">×{t.count}</span>
              </span>
              <span class="ds-dim">{t.does.join(', ')}</span>
            </span>
            <Button
              testid={`company-treat-${t.baseId}`}
              size="small"
              sound={null}
              title={`Use one ${t.name} on ${h.name}`}
              onClick={() => {
                const r = game.act((st) => treatHireling(st, t.itemId, h.id), 'treatHireling');
                if (r.ok) {
                  if (r.value.length) appEvents.emit('run', r.value);
                  uiSound('equip');
                  const line = r.value.find((e) => e.type === 'log');
                  say(line && line.type === 'log' ? line.text : `${t.name} given.`, true);
                } else say(r.message ?? 'Not now.', false);
              }}
            >
              Give
            </Button>
          </div>
        ))}
      {!h && model.members.length > 0 && <div class="ds-dim co-roster__none">Pick someone in the line.</div>}
    </section>
  );
}

export function CompanyTab() {
  const s = stateSignal.value;
  // what was said belongs to this visit of the tab
  useEffect(
    () => () => {
      message.value = null;
      confirmDismiss.value = null;
    },
    [],
  );
  if (!s.hero) return <div class="ds-char-empty">No hero.</div>;
  const model = companyModel(s);
  // the selection is an id: it may be gone (dismissed, dead) or not chosen yet — fall back to the first of the line
  const offers = model.inRun ? [] : companyRoster(s);
  let id = selected.value;
  if (!id || (!findHireling(s, id) && !offers.some((o) => o.id === id))) id = model.members[0]?.id ?? offers[0]?.id ?? null;
  if (id !== selected.peek()) selected.value = id;
  const member = id ? findHireling(s, id) : undefined;
  const offer = !member && id ? offers.find((o) => o.id === id) : undefined;
  const shown = member ?? offer;
  const msg = message.value;
  return (
    <div class="co-tab" data-testid="company-tab" data-members={model.members.length} data-can-reorder={String(model.canReorder)} data-in-run={String(model.inRun)}>
      <Line model={model} heroName={s.hero.name} />
      {shown ? (
        <Detail
          h={shown}
          rank={member ? (model.line.find((r) => r.id === member.id)?.rank ?? 0) : 0}
          offer={offer ? { fee: hireFee(offer), problem: model.offers.find((o) => o.card.id === offer.id)?.problem ?? null } : null}
          model={model}
        />
      ) : (
        <section class="co-col co-detail co-detail--none" data-testid="company-detail" data-kind="none">
          <div class="ds-dim">{model.inRun ? 'You hired nobody for this descent.' : 'Nobody to show.'}</div>
        </section>
      )}
      {model.inRun ? <Care model={model} /> : <Roster model={model} />}
      {msg && (
        <div class={`co-message ${msg.ok ? 'co-message--ok' : 'co-message--bad'}`} data-testid="company-message" data-ok={String(msg.ok)}>
          {msg.text}
        </div>
      )}
    </div>
  );
}

export const characterTab: CharacterTabDef = { id: 'company', label: 'Company', order: 40, Component: CompanyTab };
