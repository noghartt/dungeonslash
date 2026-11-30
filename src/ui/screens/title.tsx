import { useState } from 'preact/hooks';
import { game, navigate } from '../../app/game';
import { state } from '../../app/store';
import type { ScreenProps } from '../../app/router';
import { APP_VERSION } from '../../app/changelog';
import { graveyard } from '../../app/graveyard';
import { artSetInUse, settings } from '../../app/settings';
import { replayTutorial, tutorialEnabled } from '../../app/tutorial';
import { ORIGINS } from '../../data/ids';
import type { OriginId } from '../../data/ids';
import { uiIcon } from '../../render/icons';
import { isFallen, isPermadeath } from '../../sim/run/permadeath';
import type { GameMode } from '../../sim/types';
import { Button, Icon, Modal, Tooltip } from '../base';
import { diceIcon } from '../base/dice';
import { randomName } from './hunter-names';
import { TITLE_LOGO_AREA } from '../../render/env';
import { ChangelogModal, GithubLink, GraveyardModal } from './title-extras';

/** Shown until src/data/origins exists (GDD §3.2). */
const ORIGIN_BLURB: Record<OriginId, { name: string; bias: string; kit: string }> = {
  templar: { name: 'Templar', bias: 'STR / VIT', kit: 'Longsword, kite shield, chainmail, iron sallet.' },
  hunter: { name: 'Hunter', bias: 'AGI / PER', kit: 'Serrated cleaver, flintlock pistol, hunter coat, quicksilver bullets.' },
  occultist: { name: 'Occultist', bias: 'INT / WIL', kit: 'Ritual dagger, grimoire catalyst, occult vestments, two scrolls.' },
  gravedigger: { name: 'Gravedigger', bias: 'PER / LCK', kit: "Gravedigger's shovel, lantern, leather jerkin, crypt key." },
};

/** The two ways a hunt can end in death (ADR 0007 / ADR 0028), as the new-game modal explains them. */
const MODE_TEXT: Record<GameMode, { name: string; line: string }> = {
  standard: { name: 'Mortal', line: 'The Gravedigger drags you home. You lose what you carried, keep your level, tree and stash, and pay his bill.' },
  permadeath: { name: 'Permadeath', line: 'The dead stay dead. One death ends the hunt: the save is erased and your name goes to the Graveyard.' },
};

/** Title: new game (name + origin + mode), continue, settings, graveyard, changelog, source link (GDD §11). */
/**
 * The footer's line about how the game is made, true for the art set on screen: the classic set is drawn by code
 * (ADR 0002), the painted one (ADR 0036) is generated art that code cleans up onto the palette; the music is code under both (ADR 0003).
 */
export function titleCredit(set: 'legacy' | 'v2'): string {
  return set === 'legacy' ? ' · every pixel and every note is generated in code' : ' · painted with generative tools, cleaned up in code · every note is generated in code';
}

export function TitleScreen(_props: ScreenProps) {
  const [creating, setCreating] = useState(false);
  // a new hunt replaces the saved one for good: with a save, ask first
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState<OriginId>('templar');
  const [mode, setMode] = useState<GameMode>('standard');
  const [changelog, setChangelog] = useState(false);
  const [graves, setGraves] = useState(false);
  const s = state.value;
  // a fallen permadeath hunt is no save: it was erased when the hero died (app/graveyard.ts)
  const existing = s.hero && !isFallen(s) ? s.hero : null;
  const permadeath = isPermadeath(s);
  const fallen = graveyard.value;

  const create = (): void => {
    setMode('standard'); // permadeath is chosen anew for every hunt, never carried over
    setCreating(true);
  };

  const begin = (): void => {
    setCreating(false);
    game.newGame({ name: name.trim() || 'Nameless', origin, ...(mode === 'permadeath' ? { mode } : {}) });
  };

  return (
    <div class="ds-screen ds-title-screen">
      {/* the logo and the menu sit in the corner the title art keeps quiet (art-env's TITLE_LOGO_AREA) */}
      <div class="ds-title-screen__column" style={{ left: `${TITLE_LOGO_AREA.x}px`, top: `${TITLE_LOGO_AREA.y}px`, width: `${TITLE_LOGO_AREA.w}px` }}>
        <h1 class="ds-logo" data-testid="title-logo">
          DungeonSlash
        </h1>
        <p class="ds-title-screen__sub">Beneath Gravenhold, the dead keep what they take</p>
        <div class="ds-col ds-title-screen__menu">
          {/* with a save, Continue is the main action and comes first; without one, starting a hunt is */}
          {existing && (
            <Button testid="title-continue" variant="primary" size="large" block onClick={() => game.continueGame()}>
              Continue
            </Button>
          )}
          <Button testid="title-new-game" variant={existing ? 'default' : 'primary'} size="large" block onClick={() => (existing ? setConfirming(true) : create())}>
            New Hunt
          </Button>
          {!existing && (
            <Button testid="title-continue" size="large" block disabled>
              Continue
            </Button>
          )}
          <Button testid="title-settings" size="large" block onClick={() => navigate('settings')}>
            Settings
          </Button>
          {/* post-MVP tutorial (ADR 0035): once a tour was seen or skipped, it can be had again */}
          {tutorialEnabled.value && (settings.value.tutorial?.seen?.length ?? 0) > 0 && (
            <Button
              testid="title-tutorial"
              block
              title="The tours of Gravenhold, the map and the first fight, from the start"
              onClick={() => {
                replayTutorial();
                if (existing) game.continueGame();
              }}
            >
              Replay the tutorial
            </Button>
          )}
          {fallen.length > 0 && (
            <Button testid="title-graveyard" block onClick={() => setGraves(true)}>
              {`The Graveyard (${fallen.length})`}
            </Button>
          )}
        </div>
        {existing && (
          <p class="ds-title-screen__save" data-testid="title-save-info" data-mode={permadeath ? 'permadeath' : 'standard'}>
            {existing.name}, level {existing.level} {ORIGIN_BLURB[existing.origin]?.name ?? existing.origin}
            {permadeath && (
              <span class="ds-title-screen__mode">
                <Icon source={uiIcon('skull')} />
                Permadeath
              </span>
            )}
          </p>
        )}
      </div>
      <p class="ds-title-screen__foot">
        <button type="button" class="ds-title-screen__version" data-testid="title-changelog" aria-label={`Version ${APP_VERSION}: changelog`} onClick={() => setChangelog(true)}>
          {`v${APP_VERSION} · Changelog`}
        </button>
        {titleCredit(artSetInUse.value)}
      </p>
      <div class="ds-title-screen__corner">
        <GithubLink />
      </div>
      <ChangelogModal open={changelog} onClose={() => setChangelog(false)} />
      <GraveyardModal open={graves && fallen.length > 0} onClose={() => setGraves(false)} fallen={fallen} />

      <Modal
        open={confirming && !!existing}
        title="Abandon this hunt?"
        testid="newgame-confirm"
        width={250}
        variant="blood"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button testid="newgame-confirm-keep" onClick={() => setConfirming(false)} sound="close">
              Keep {existing?.name ?? 'the hunter'}
            </Button>
            <Button
              testid="newgame-confirm-abandon"
              variant="danger"
              onClick={() => {
                setConfirming(false);
                create();
              }}
            >
              Start anew
            </Button>
          </>
        }
      >
        <p class="ds-prose" data-testid="newgame-confirm-text">
          {existing?.name ?? 'Your hunter'}, level {existing?.level ?? 1}, the Vault and everything in it will be gone for good. There is one grave per save.
        </p>
      </Modal>

      <Modal
        open={creating}
        title="Who goes down?"
        testid="newgame"
        width={290}
        onClose={() => setCreating(false)}
        footer={
          <>
            <Button testid="newgame-cancel" onClick={() => setCreating(false)} sound="close">
              Cancel
            </Button>
            <Button testid="newgame-begin" variant="primary" onClick={begin}>
              Begin
            </Button>
          </>
        }
      >
        <form
          class="ds-col"
          onSubmit={(e) => {
            e.preventDefault();
            begin();
          }}
        >
          <label class="ds-field">
            <span class="ds-label">Name</span>
            <input
              class="ds-input ds-grow"
              data-testid="newgame-name"
              maxLength={16}
              placeholder="Nameless"
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            {/* post-MVP controller support (ADR 0033): a pad cannot type, the die names the hunter */}
            <Button testid="newgame-random-name" size="small" title="A random name" onClick={() => setName(randomName(name))}>
              <Icon source={diceIcon()} />
            </Button>
          </label>
          <div class="ds-divider" />
          <span class="ds-label">Origin</span>
          <div class="ds-row ds-wrap">
            {ORIGINS.map((id) => (
              <Tooltip key={id} title={ORIGIN_BLURB[id].name} content={`${ORIGIN_BLURB[id].bias}\n${ORIGIN_BLURB[id].kit}`}>
                <Button testid={`newgame-origin-${id}`} class="ds-origin" selected={origin === id} onClick={() => setOrigin(id)}>
                  {ORIGIN_BLURB[id].name}
                  <span class="ds-caps ds-dim">{ORIGIN_BLURB[id].bias}</span>
                </Button>
              </Tooltip>
            ))}
          </div>
          <p class="ds-dim" data-testid="newgame-kit">
            {ORIGIN_BLURB[origin].kit}
          </p>
          <div class="ds-divider" />
          <span class="ds-label">When you die</span>
          <div class="ds-row ds-newgame-modes" role="radiogroup" aria-label="When you die">
            {(['standard', 'permadeath'] as const).map((id) => (
              <Button key={id} testid={`newgame-mode-${id}`} class="ds-newgame-mode" selected={mode === id} onClick={() => setMode(id)}>
                {id === 'permadeath' && <Icon source={uiIcon('skull')} />}
                {MODE_TEXT[id].name}
              </Button>
            ))}
          </div>
          <p class={mode === 'permadeath' ? 'ds-blood' : 'ds-dim'} data-testid="newgame-mode-text" data-mode={mode}>
            {MODE_TEXT[mode].line}
          </p>
        </form>
      </Modal>
    </div>
  );
}
