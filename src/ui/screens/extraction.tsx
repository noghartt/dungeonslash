/**
 * Extraction summary (GDD §9.1): you climbed out. How (boss, rope ladder, return bell), the haul brought home with
 * its worth, the coins banked, XP / levels / kills, and the wounds and traumas carried home. Then Gravenhold.
 *
 * Test ids: `screen-extraction`, `extraction-panel`, `extraction-method` (data-method), `extraction-haul`,
 * `extraction-value` (data-value), `extraction-gold` (data-gold), `extraction-xp`, `extraction-levels`,
 * `extraction-debt` (data-repaid, data-debt), `extraction-scars`, `extraction-return`.
 */
import { game } from '../../app/game';
import { registerScene } from '../../app/scenes';
import { VillageScene, getVillageArt } from '../../render/scenes/village';
import type { ScreenProps } from '../../app/router';
import { state } from '../../app/store';
import { Button, Panel } from '../base';
import { DEBT_REPAY_SHARE_PCT } from '../../data/ids';
import { shareWords, EXTRACTION_METHODS, conditionName, dungeonName, plural, splitScars, traumaName, woundName } from '../run/labels';
import { summaryRows } from '../run/model';
import { Haul, StatLine } from '../run/summary';
import '../run/run.css';

// home: the same Gravenhold under the blood moon as the hub (ui-village's scene), nothing highlighted
registerScene('extraction', () => new VillageScene({ getArt: getVillageArt, getHovered: () => null }));

export function ExtractionScreen(_props: ScreenProps) {
  const last = state.value.lastRun;
  const method = last?.method ?? 'boss';
  // what is unspent NOW (the player may have allocated them since): never promise points that are gone
  const points = state.value.hero?.skillPoints ?? 0;
  const scars = splitScars(last?.wounds ?? [], (last as { conditions?: string[] } | null)?.conditions);
  return (
    <div class="ds-screen extract-screen">
      <Panel title="Out of the dark" class="extract-panel" testid="extraction-panel">
        {last ? (
          <>
            <p class="extract-lead ds-prose" data-testid="extraction-method" data-method={method}>
              {`${EXTRACTION_METHODS[method]}. ${dungeonName(last.dungeon)}, level ${last.depth}.`}
            </p>
            <h3 class="ds-label">Brought home</h3>
            <Haul rows={summaryRows(last.items)} testid="extraction-haul" tone="found" empty="Nothing but your life." max={24} />
            <div class="extract-stats">
              <StatLine label="Goods worth" testid="extraction-value" tone="gold">
                <span data-value={last.itemsValue}>{`${last.itemsValue} gold`}</span>
              </StatLine>
              <StatLine label="Coins banked" testid="extraction-gold" tone={last.gold ? 'gold' : undefined}>
                <span data-gold={last.gold}>{last.gold}</span>
              </StatLine>
              {(last.debtRepaid ?? 0) > 0 && (
                <StatLine label="To the Gravedigger" testid="extraction-debt" tone="hurt">
                  <span data-repaid={last.debtRepaid} data-debt={last.debt ?? 0}>{`${last.debtRepaid} repaid (${shareWords(DEBT_REPAY_SHARE_PCT)} of what came home)${last.debt ? ` · ${last.debt} still owed` : ' · debt cleared'}`}</span>
                </StatLine>
              )}
              <StatLine label="Experience" testid="extraction-xp">{`${last.counters.xpGained} XP`}</StatLine>
              <StatLine label="Levels" testid="extraction-levels" tone={last.levelsGained ? 'good' : undefined}>
                {last.levelsGained ? `+${last.levelsGained}${points > 0 ? ` — ${plural(points, 'point')} ${points === 1 ? 'waits' : 'wait'} in the tree` : ''}` : 'none'}
              </StatLine>
              <StatLine label="The walk">{`${plural(last.counters.roomsCleared, 'room')} · ${plural(last.counters.kills, 'kill')} · ${plural(last.counters.bossesKilled, 'boss', 'bosses')}`}</StatLine>
              <StatLine label="Carried home" testid="extraction-scars" tone={last.wounds.length || last.traumasGained.length ? 'wound' : undefined}>
                {[...scars.wounds.map((w) => woundName(w as never)), ...scars.conditions.map((c) => `${conditionName(c)} (wears off)`), ...last.traumasGained.map((t) => `${traumaName(t)} (trauma)`)].join(', ') || 'no new scars'}
              </StatLine>
            </div>
          </>
        ) : (
          <p class="ds-dim">The summary of the haul goes here.</p>
        )}
        <div class="after-actions">
          <Button testid="extraction-return" variant="primary" size="large" onClick={() => void game.returnToVillage()}>
            Back to Gravenhold
          </Button>
        </div>
      </Panel>
    </div>
  );
}
