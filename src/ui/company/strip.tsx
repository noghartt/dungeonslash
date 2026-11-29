/**
 * The company at a glance, wherever the hero is summarised (post-MVP hirelings, ADR 0030):
 *  - `<CompanyStrip />` in the village hero panel: a face, a name and an HP bar per hireling, or who is for hire;
 *  - `<CompanyHud />` in the exploration strip: a pair of bars per hireling (HP over stress), hidden when alone;
 *  - `<CompanyFates />` on the death and extraction screens: what became of each of them.
 * All open the Company tab of the character screen.
 *
 * Test ids: village-company (data-members / -offers), village-company-<id>, hud-company (data-members),
 * hud-company-<id> (data-hp / -max / -stress), <testid> + <testid>-<i> (data-fate) for the fates.
 */
import { useEffect } from 'preact/hooks';
import { navigate } from '../../app/game';
import { padFocus, registerPadHandler } from '../../app/input';
import { state as stateSignal } from '../../app/store';
import { HIRELINGS_MAX, HIRELING_STRESS_MAX } from '../../data/ids';
import { getHirelingClass } from '../../data/hirelings';
import type { CompanyFate } from '../../sim/types';
import { Tooltip, inputKind } from '../base';
import { companyModel } from './model';
import { HirelingPortrait } from './portrait';
import './company.css';

const openCompany = (): void => void navigate('character', { tab: 'company' });

/** The village hero panel's last row. */
export function CompanyStrip() {
  const s = stateSignal.value;
  // Pad and arrow keys (ADR 0033): the village's building hotspots are big boxes that reach up behind the hero panel,
  // so plain spatial navigation steps over this row. The portrait above it leads down to it, and it leads back up.
  useEffect(
    () =>
      registerPadHandler({
        nav(dir, focused) {
          const id = focused?.dataset['testid'];
          const to = id === 'village-hero-portrait' && dir === 'down' ? 'village-company' : id === 'village-company' && dir === 'up' ? 'village-hero-portrait' : null;
          const el = to ? document.querySelector<HTMLElement>(`[data-testid="${to}"]`) : null;
          if (!el) return false;
          padFocus(el);
          return true;
        },
      }),
    [],
  );
  if (!s.hero) return null;
  const m = companyModel(s);
  const hint = inputKind.value === 'touch' ? 'Tap' : 'Click';
  return (
    <button type="button" class="co-strip" data-testid="village-company" data-members={m.members.length} data-offers={m.offers.length} title={`Your company (${hint.toLowerCase()} to open): hire, dismiss, order the line`} onClick={openCompany}>
      <span class="co-strip__label">Company</span>
      {m.members.length === 0 ? (
        <span class="co-strip__none">
          {m.offers.length > 0 ? `You march alone · ${m.offers.length} for hire at the Gate` : 'You march alone'}
        </span>
      ) : (
        <span class="co-strip__members">
          {m.members.map((c) => (
            <span key={c.id} class="co-chip" data-testid={`village-company-${c.id}`} data-hp={c.hp} data-max={c.maxHp}>
              <HirelingPortrait card={c} size={32} class="co-chip__face" />
              <span class="co-chip__name">{c.name}</span>
              <span class="co-mini co-mini--hp">
                <span style={{ width: `${Math.round((100 * c.hp) / Math.max(1, c.maxHp))}%` }} />
              </span>
            </span>
          ))}
          <span class={`co-strip__wages ${m.unpaid.length > 0 ? 'ds-blood' : 'ds-dim'}`} data-testid="village-company-wages" data-value={m.wages}>
            {m.members.length}/{HIRELINGS_MAX} · {m.wages}g
          </span>
        </span>
      )}
    </button>
  );
}

/** The exploration strip's party summary: nothing at all when the hero marches alone. */
export function CompanyHud() {
  const s = stateSignal.value;
  if (!s.hero || !s.run) return null;
  const m = companyModel(s);
  if (m.members.length === 0) return null;
  return (
    <Tooltip
      title={`Company (${m.members.length})`}
      content={
        <div class="run-tip">
          {m.line.map((r) =>
            r.kind === 'hero' ? (
              <p key={r.id} class="ds-gold">{`${r.rank}. You`}</p>
            ) : (
              <p key={r.id} class={r.card.hp * 3 < r.card.maxHp ? 'ds-blood' : ''}>{`${r.rank}. ${r.card.name}, ${r.card.className.toLowerCase()}: ${r.card.hp}/${r.card.maxHp} HP · stress ${r.card.stress}${r.card.ailment ? ` · ${r.card.ailment}` : ''}`}</p>
            ),
          )}
          <p class="ds-dim">{m.canReorder ? 'The line can be re-ordered now.' : 'The line stands until a rest or the next level.'} They eat when you eat.</p>
          <p class="ds-dim">{inputKind.value === 'touch' ? 'Tap for the company.' : 'Click for the company.'}</p>
        </div>
      }
    >
      <button type="button" class="co-hud" data-testid="hud-company" data-members={m.members.length} data-can-reorder={String(m.canReorder)} onClick={openCompany}>
        {m.members.map((c) => (
          <span key={c.id} class={`co-hud__one ${c.hp * 3 < c.maxHp ? 'co-hud__one--low' : ''}`} data-testid={`hud-company-${c.id}`} data-hp={c.hp} data-max={c.maxHp} data-stress={c.stress}>
            <span class="co-mini co-mini--hp">
              <span style={{ width: `${Math.round((100 * c.hp) / Math.max(1, c.maxHp))}%` }} />
            </span>
            <span class="co-mini co-mini--stress">
              <span style={{ width: `${Math.round((100 * c.stress) / HIRELING_STRESS_MAX)}%` }} />
            </span>
          </span>
        ))}
      </button>
    </Tooltip>
  );
}

const FATE_WORD: Record<CompanyFate['fate'], string> = {
  returned: 'came home with you',
  dead: 'fell below',
  deserted: 'deserted',
  escaped: 'got out alive',
  lost: 'never came out',
};
const FATE_TONE: Record<CompanyFate['fate'], string> = { returned: 'co-fate--ok', dead: 'co-fate--bad', deserted: 'co-fate--warn', escaped: 'co-fate--ok', lost: 'co-fate--bad' };

/** What became of the company on the last expedition (death and extraction screens). Nothing when the hero went alone. */
export function CompanyFates({ fates, testid }: { fates: readonly CompanyFate[] | undefined; testid: string }) {
  if (!fates || fates.length === 0) return null;
  return (
    <div class="co-fates" data-testid={testid} data-count={fates.length}>
      <span class="co-fates__label">Company</span>
      {fates.map((f, i) => (
        <span key={`${f.name}${i}`} class={`co-fate ${FATE_TONE[f.fate]}`} data-testid={`${testid}-${i}`} data-fate={f.fate}>
          {f.name} the {getHirelingClass(f.classId).name.toLowerCase()} {FATE_WORD[f.fate]}
        </span>
      ))}
    </div>
  );
}
