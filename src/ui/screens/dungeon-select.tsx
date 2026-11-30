/**
 * Gravedigger's Gate (GDD §9, §10): choose a dungeon, inspect enemy families and deepest depth reached,
 * review the loadout check from `loadoutWarnings(state)` with one-click shortcuts to fix problems,
 * confirm before descending with severe warnings, or step back to Gravenhold.
 */
import { useEffect, useState } from 'preact/hooks';
import { game, navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state as stateSignal } from '../../app/store';
import { isAction } from '../../app/input/bindings';
import { uiSound } from '../../app/ui-sound';
import type { DungeonId } from '../../data/ids';
import { uiIcon } from '../../render/icons';
import { Button, Icon, Modal, Panel, Term, hintSuffix } from '../base';
import { SEALED_HINT, dungeonEnterable, dungeonName, fixForWarning, getLoadoutWarnings, listDungeons, loadoutSnapshot } from '../village';
import type { WarningFix } from '../village';
import '../village/village.css';
// post-MVP hirelings (ADR 0030)
import { companyLabel } from '../company/model';
import '../company/company.css';

function runFix(fix: WarningFix): void {
  if (fix.kind === 'stash') {
    navigate('stash');
  } else if (fix.kind === 'tree') {
    navigate('tree');
  } else if (fix.kind === 'character') {
    navigate('character', fix.tab ? { tab: fix.tab } : {});
  } else {
    // Village shops require village phase (flow.ts: canOpenSide('shop', 'gate') is false)
    game.closeGate();
    navigate('shop', { building: fix.building });
  }
}

// --- post-MVP glossary terms (ADR 0034): what each loadout warning is about, explained on hover ---
const WARNING_TERMS: Readonly<Record<string, string>> = {
  no_rations: 'hunger',
  few_rations: 'hunger',
  company_rations: 'hunger',
  no_light: 'light',
  no_torches: 'light',
  no_belt: 'belt',
  empty_belt: 'belt',
  no_meds: 'wounds',
  no_surgery_kit: 'wounds',
  wounded: 'wounds',
  low_hp: 'deaths_door',
  unspent_points: 'tree',
  unprepared_scrolls: 'scroll_slots',
  afflicted: 'afflictions',
  stressed: 'stress',
  company_unpaid: 'company',
  no_backpack: 'inventory',
};

export function DungeonSelectScreen(_props: ScreenProps) {
  const s = stateSignal.value;
  const h = s.hero;
  const v = s.village;
  const [confirmDungeon, setConfirmDungeon] = useState<DungeonId | null>(null);

  const dungeons = listDungeons();
  const warnings = getLoadoutWarnings(s);
  const severeWarnings = warnings.filter((w) => w.severe);
  const snap = loadoutSnapshot(s);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('.ds-modal')) return;
      if (isAction(event, 'back')) {
        event.preventDefault();
        uiSound('close');
        game.closeGate();
      } else if (isAction(event, 'character')) {
        event.preventDefault();
        uiSound('open');
        navigate('character');
      } else if (isAction(event, 'tree')) {
        event.preventDefault();
        uiSound('open');
        navigate('tree');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const attemptEnter = (id: DungeonId): void => {
    if (severeWarnings.length > 0) {
      setConfirmDungeon(id);
      return;
    }
    void game.enterDungeon(id);
  };

  const confirmEnter = (): void => {
    const id = confirmDungeon;
    setConfirmDungeon(null);
    if (id) void game.enterDungeon(id);
  };

  return (
    <div class="ds-screen ds-gate" data-testid="dungeon_select-screen">
      <header class="ds-gate__bar" data-testid="dungeon_select-bar">
        <span class="ds-heading ds-gate__title">Gravedigger&apos;s Gate</span>
        <span class="ds-label">Choose where to descend</span>
        <span class="ds-grow" />
        <span class="ds-gate__gold" data-testid="dungeon_select-gold" title="Banked gold in Gravenhold">
          <Icon source={uiIcon('gold')} />
          <span>{v.gold}g</span>
        </span>
        <nav class="ds-row" data-testid="nav">
          <Button testid="nav-character" size="small" onClick={() => navigate('character')}>
            Hero
          </Button>
          <Button testid="nav-tree" size="small" onClick={() => navigate('tree')}>
            <span>Tree</span>
            {h && h.skillPoints > 0 && <span class="ds-village__badge">+{h.skillPoints}</span>}
          </Button>
          <Button testid="nav-settings" size="small" onClick={() => navigate('settings')}>
            Settings
          </Button>
          <Button testid="dungeon_select-back" size="small" sound="close" title={`Back to Gravenhold${hintSuffix('back')}`} onClick={() => void game.closeGate()}>
            Back
          </Button>
        </nav>
      </header>

      <div class="ds-gate__body">
        <section class="ds-gate__cards" data-testid="dungeon_select-cards">
          {dungeons.map((d) => {
            const enterable = dungeonEnterable(s, d);
            const deepest = v.progress[d.id] ?? 0;
            const under = h !== null && h.level < d.tunedLevel;
            const farUnder = h !== null && h.level < d.tunedLevel - 2;
            const tunedTip = `Depth 1 is tuned for level ${d.tunedLevel} (boss: level ${d.bossTunedLevel}).${h ? ` You are level ${h.level}.` : ''}${farUnder ? ' Below that, its rooms can kill a healthy hero.' : under ? ' It will be hard.' : ''}`;
            return (
              <Panel
                key={d.id}
                title={d.name}
                variant={enterable ? 'default' : 'dark'}
                class={`ds-dungeon-card ${enterable ? '' : 'ds-dungeon-card--locked'}`}
                testid={`dungeon_select-card-${d.id}`}
              >
                <div class="ds-label ds-dungeon-card__sub">{d.subtitle}</div>
                <div class="ds-dungeon-card__meta">
                  <div class="ds-dungeon-card__meta-row">
                    <span
                      class={`ds-dungeon-card__state ${enterable ? 'ds-dungeon-card__state--open' : 'ds-dungeon-card__state--locked'}`}
                      data-testid={`dungeon_select-state-${d.id}`}
                      data-unlocked={String(enterable)}
                    >
                      <Icon source={uiIcon(enterable ? 'check' : 'lock')} />
                      <span>{enterable ? 'Unlocked' : d.available ? 'Locked' : 'Sealed'}</span>
                    </span>
                    <span class="ds-dungeon-card__depth" data-testid={`dungeon_select-depth-${d.id}`} data-depth={deepest}>
                      {deepest > 0 ? `Depth ${deepest}` : 'Unexplored'}
                    </span>
                  </div>
                  <div
                    class={`ds-dungeon-card__danger ${farUnder ? 'ds-dungeon-card__danger--high' : under ? 'ds-dungeon-card__danger--warn' : ''}`}
                    data-testid={`dungeon_select-danger-${d.id}`}
                    data-tuned={d.tunedLevel}
                    data-boss-tuned={d.bossTunedLevel}
                    data-under={farUnder ? 'far' : under ? 'yes' : 'no'}
                    data-underleveled={String(under)}
                    title={tunedTip}
                  >
                    <span>{d.dangerTier ?? 'Danger'}</span>
                    <span>Tuned Lv {d.tunedLevel}</span>
                  </div>
                </div>

                <p class="ds-dungeon-card__desc">{d.description}</p>

                <div class="ds-dungeon-card__section">
                  <span class="ds-label">Enemy families</span>
                  {d.enemyFamilies.length > 0 && (
                    <div class="ds-dungeon-card__tags" data-testid={`dungeon_select-enemies-${d.id}`}>
                      {d.enemyFamilies.map((fam) => (
                        <span key={fam} class="ds-dungeon-card__tag">
                          {fam}
                        </span>
                      ))}
                    </div>
                  )}
                  {d.enemyNames.length > 0 && <div class="ds-dungeon-card__foes">{d.enemyNames.join(' · ')}</div>}
                  {d.firstBossName && (
                    <div class="ds-dungeon-card__boss" data-testid={`dungeon_select-boss-${d.id}`}>
                      Depth 1 Boss: {d.firstBossName}{' '}
                      <span class="ds-dungeon-card__boss-lv">(Lv {d.bossTunedLevel})</span>
                    </div>
                  )}
                </div>

                {d.favouredTags.length > 0 && (
                  <div class="ds-dungeon-card__section">
                    <span class="ds-label">Favoured spoils</span>
                    <div class="ds-dungeon-card__tags">
                      {d.favouredTags.map((tag) => (
                        <span key={tag} class="ds-dungeon-card__tag ds-dungeon-card__tag--loot">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {!enterable && (
                  <div class="ds-dungeon-card__locknote" data-testid={`dungeon_select-locknote-${d.id}`}>
                    {d.available ? d.lockHint : SEALED_HINT}
                  </div>
                )}
                {enterable && farUnder && h && (
                  <div class="ds-dungeon-card__tuned-warn" data-testid={`dungeon_select-tuned-warn-${d.id}`}>
                    Tuned for level {d.tunedLevel}. You are level {h.level}.
                  </div>
                )}

                <div class="ds-dungeon-card__foot">
                  <Button
                    testid={`dungeon_select-enter-${d.id}`}
                    variant={enterable ? (severeWarnings.length > 0 ? 'danger' : 'primary') : 'default'}
                    block
                    disabled={!enterable}
                    class={enterable && severeWarnings.length > 0 ? 'ds-dungeon-card__enter--warn' : ''}
                    onClick={() => attemptEnter(d.id)}
                  >
                    {enterable ? (severeWarnings.length > 0 ? `Enter · ${severeWarnings.length} severe` : 'Enter') : d.available ? 'Locked' : 'Sealed'}
                  </Button>
                </div>
              </Panel>
            );
          })}
        </section>

        <Panel
          title="Loadout Check"
          variant={severeWarnings.length > 0 ? 'blood' : 'default'}
          class="ds-gate__loadout"
          testid="dungeon_select-loadout"
          actions={
            <span
              class={`ds-gate__status ${severeWarnings.length > 0 ? 'ds-gate__status--danger' : warnings.length > 0 ? 'ds-gate__status--warn' : 'ds-gate__status--ok'}`}
              data-testid="dungeon_select-loadout-status"
            >
              {severeWarnings.length > 0
                ? `${severeWarnings.length} severe`
                : warnings.length > 0
                  ? `${warnings.length} note${warnings.length === 1 ? '' : 's'}`
                  : 'Ready'}
            </span>
          }
        >
          <div class="ds-gate__snapshot" data-testid="dungeon_select-snapshot">
            <span
              class={`ds-gate__snap-item ds-gate__snap-item--vital ${snap.weakestVital.pct < 0.35 ? 'ds-gate__snap-item--danger' : ''}`}
              data-testid="dungeon_select-vital"
              data-vital-part={snap.weakestVital.part}
              data-critical={String(snap.weakestVital.pct < 0.35)}
              title={`Vital parts (0 HP = Death's Door): Head ${snap.head.hp}/${snap.head.max} · Torso ${snap.torso.hp}/${snap.torso.max}`}
            >
              <span class="ds-dim">Vital ({snap.weakestVital.label})</span>
              <span class={snap.weakestVital.pct < 0.35 ? 'ds-blood' : snap.weakestVital.pct < 0.6 ? 'ds-gold' : ''}>
                {snap.weakestVital.hp}/{snap.weakestVital.max}
              </span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">HP</span>
              <span class={snap.hp < snap.maxHp * 0.5 ? 'ds-blood' : ''}>
                {snap.hp}/{snap.maxHp}
              </span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">Stress</span>
              <span class={snap.stress >= 100 ? 'ds-blood' : ''}>{snap.stress}</span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">Rations</span>
              <span class={snap.rations === 0 ? 'ds-gold' : ''}>{snap.rations}</span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">Torches</span>
              <span class={snap.torches === 0 ? 'ds-gold' : ''}>{snap.torches}</span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">Belt</span>
              <span class={snap.beltUsed === 0 ? 'ds-gold' : ''}>
                {snap.beltMax === 0 ? 'no belt' : `${snap.beltUsed}/${snap.beltMax}`}
              </span>
            </span>
            <span class="ds-gate__snap-item">
              <span class="ds-dim">Points</span>
              <span class={h && h.skillPoints > 0 ? 'ds-gold' : ''}>{h?.skillPoints ?? 0}</span>
            </span>
          </div>

          <div class="ds-gate__warnings ds-scroll" data-testid="dungeon_select-warnings">
            {warnings.length === 0 ? (
              <div class="ds-gate__ready" data-testid="dungeon_select-ready">
                <Icon source={uiIcon('check')} />
                <span>Kit is sound. The dark awaits.</span>
              </div>
            ) : (
              warnings.map((w) => {
                const fix = fixForWarning(w);
                return (
                  <div
                    key={w.id}
                    class={`ds-gate__warn ${w.severe ? 'ds-gate__warn--severe' : ''}`}
                    data-testid={`dungeon_select-warning-${w.id}`}
                    data-severe={String(w.severe)}
                  >
                    <span class="ds-gate__warn-text">
                      <Icon source={uiIcon('warn')} />
                      {WARNING_TERMS[w.id] ? (
                        <Term id={WARNING_TERMS[w.id] as string} class="ds-term--quiet">
                          {w.text}
                        </Term>
                      ) : (
                        <span>{w.text}</span>
                      )}
                    </span>
                    <Button testid={`dungeon_select-fix-${w.id}`} size="small" onClick={() => runFix(fix)}>
                      {fix.label}
                    </Button>
                  </div>
                );
              })
            )}
          </div>

          <div class="ds-gate__prep">
            <span class="ds-label">Prepare</span>
            <div class="ds-gate__prep-btns">
              <Button testid="dungeon_select-open-stash" size="small" onClick={() => navigate('stash')}>
                Vault
              </Button>
              <Button
                testid="dungeon_select-open-market"
                size="small"
                onClick={() => {
                  game.closeGate();
                  navigate('shop', { building: 'market' });
                }}
              >
                Market
              </Button>
              <Button testid="dungeon_select-open-character" size="small" onClick={() => navigate('character', { tab: 'gear' })}>
                Hero
              </Button>
              {/* post-MVP hirelings (ADR 0030): who marches with you, who is for hire, the order of the line */}
              <Button testid="dungeon_select-open-company" size="small" class="ds-gate__prep-company" onClick={() => navigate('character', { tab: 'company' })}>
                {companyLabel(s)}
              </Button>
            </div>
          </div>
        </Panel>
      </div>

      <Modal
        open={confirmDungeon !== null}
        testid="dungeon_select-confirm"
        variant="blood"
        width={260}
        title={confirmDungeon ? `Enter ${dungeonName(confirmDungeon)} anyway?` : 'Descend unprepared?'}
        onClose={() => setConfirmDungeon(null)}
        footer={
          <>
            <Button testid="dungeon_select-confirm-cancel" sound="close" onClick={() => setConfirmDungeon(null)}>
              Turn back
            </Button>
            <Button testid="dungeon_select-confirm-enter" variant="primary" onClick={confirmEnter}>
              Descend anyway
            </Button>
          </>
        }
      >
        <div class="ds-gate-confirm">
          <p class="ds-gate-confirm__note">Severe warnings remain before entering the dark:</p>
          <ul class="ds-gate-confirm__list">
            {severeWarnings.map((w) => (
              <li key={w.id}>{w.text}</li>
            ))}
          </ul>
          <p class="ds-gate-confirm__note">Die below and everything carried outside the secure pouch is lost.</p>
        </div>
      </Modal>
    </div>
  );
}
