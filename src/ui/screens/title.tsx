import { useState } from 'preact/hooks';
import { game, navigate } from '../../app/game';
import { hero } from '../../app/store';
import type { ScreenProps } from '../../app/router';
import { ORIGINS } from '../../data/ids';
import type { OriginId } from '../../data/ids';
import { Button, Icon, Modal, Tooltip } from '../base';
import { diceIcon } from '../base/dice';
import { randomName } from './hunter-names';
import { TITLE_LOGO_AREA } from '../../render/env';

/** Shown until src/data/origins exists (GDD §3.2). */
const ORIGIN_BLURB: Record<OriginId, { name: string; bias: string; kit: string }> = {
  templar: { name: 'Templar', bias: 'STR / VIT', kit: 'Longsword, kite shield, chainmail, iron sallet.' },
  hunter: { name: 'Hunter', bias: 'AGI / PER', kit: 'Serrated cleaver, flintlock pistol, hunter coat, quicksilver bullets.' },
  occultist: { name: 'Occultist', bias: 'INT / WIL', kit: 'Ritual dagger, grimoire catalyst, occult vestments, two scrolls.' },
  gravedigger: { name: 'Gravedigger', bias: 'PER / LCK', kit: "Gravedigger's shovel, lantern, leather jerkin, crypt key." },
};

/** Title: new game (name + origin), continue, settings (GDD §11). */
export function TitleScreen(_props: ScreenProps) {
  const [creating, setCreating] = useState(false);
  // a new hunt replaces the saved one for good: with a save, ask first
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState<OriginId>('templar');
  const existing = hero.value;

  const begin = (): void => {
    setCreating(false);
    game.newGame({ name: name.trim() || 'Nameless', origin });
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
          <Button testid="title-new-game" variant={existing ? 'default' : 'primary'} size="large" block onClick={() => (existing ? setConfirming(true) : setCreating(true))}>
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
        </div>
        {existing && (
          <p class="ds-title-screen__save" data-testid="title-save-info">
            {existing.name}, level {existing.level} {ORIGIN_BLURB[existing.origin]?.name ?? existing.origin}
          </p>
        )}
      </div>
      <p class="ds-title-screen__foot">v0.0.1 · every pixel and every note is generated in code</p>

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
                setCreating(true);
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
        </form>
      </Modal>
    </div>
  );
}
