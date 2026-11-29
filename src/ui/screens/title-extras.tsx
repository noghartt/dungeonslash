/**
 * The title's extras (ADR 0028): the GitHub link, the Changelog and the Graveyard (permadeath's Fallen).
 *
 * Test ids: `title-github` (a link), `changelog` (modal), `changelog-entry-<version>`, `graveyard` (modal),
 * `graveyard-entry-<n>`.
 */
import { CHANGELOG } from '../../app/changelog';
import { findOrigin } from '../../data/origins';
import { uiIcon } from '../../render/icons';
import type { FallenHero } from '../../sim/types';
import { Icon, Modal, Tooltip } from '../base';
import { deathLine, dungeonName, plural } from '../run/labels';
import './title.css';

export const SOURCE_URL = 'https://github.com/noghartt/dungeonslash';

/** A pixel GitHub mark (render/icons `uiIcon('github')`, drawn in code) linking to the source. */
export function GithubLink() {
  return (
    <Tooltip content="Source on GitHub" class="ds-title-github">
      <a class="ds-btn ds-btn--ghost ds-btn--small ds-title-github__link" data-testid="title-github" href={SOURCE_URL} target="_blank" rel="noopener noreferrer" aria-label="Source on GitHub">
        <Icon source={uiIcon('github')} scale={2} />
      </a>
    </Tooltip>
  );
}

export function ChangelogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="Changelog" testid="changelog" width={380} onClose={onClose}>
      <div class="ds-changelog ds-scroll" data-testid="changelog-list" tabIndex={0} role="region" aria-label="Changelog entries">
        {CHANGELOG.map((e) => (
          <section key={e.version} class="ds-changelog__entry" data-testid={`changelog-entry-${e.version}`} data-version={e.version}>
            <h3 class="ds-changelog__head">
              <span class="ds-heading ds-gold">{`v${e.version}`}</span>
              <span class="ds-heading">{e.title}</span>
              <span class="ds-label ds-changelog__date">{e.date}</span>
            </h3>
            <ul class="ds-changelog__list ds-prose">
              {e.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function fallenLine(e: FallenHero): string {
  return `${deathLine(e.cause, e.killer)}. ${dungeonName(e.dungeon)}, level ${e.depth}.`;
}

export function GraveyardModal({ open, onClose, fallen }: { open: boolean; onClose: () => void; fallen: readonly FallenHero[] }) {
  return (
    <Modal open={open} title="The Graveyard" testid="graveyard" width={340} variant="blood" onClose={onClose}>
      <p class="ds-prose ds-dim ds-graveyard__intro">Here lie the hunters who chose to stay dead.</p>
      <ol class="ds-graveyard ds-scroll" data-testid="graveyard-list" tabIndex={0} aria-label="The fallen hunters">
        {fallen.map((e, n) => (
          <li key={e.id} class="ds-graveyard__row" data-testid={`graveyard-entry-${n}`} data-name={e.name}>
            <Icon source={uiIcon('skull')} class="ds-graveyard__skull" />
            <div class="ds-graveyard__text">
              <div class="ds-row ds-between">
                <span class="ds-heading">{e.name}</span>
                {e.date && <span class="ds-label">{e.date}</span>}
              </div>
              <div class="ds-label">{`Lv ${e.level} ${findOrigin(e.origin)?.name ?? e.origin} · ${plural(e.expeditions, 'expedition')} · ${plural(e.kills, 'kill')}`}</div>
              <div class="ds-prose ds-blood">{fallenLine(e)}</div>
            </div>
          </li>
        ))}
      </ol>
    </Modal>
  );
}
