import { back } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { artOverride, artSetInUse, chooseArtSet, chooseSoundSet, resetSettings, settings, soundOverride, soundSetInUse, updateSettings } from '../../app/settings';
import { audio, soundV2Unsupported } from '../../app/audio-port';
import { COMBAT_SPEEDS, GORE_LEVELS } from '../../data/ids';
import type { AudioBus } from '../../data/ids';
import { Button, Panel, Tabs } from '../base';
import { useState } from 'preact/hooks';
import { ControlsSection } from './settings-controls';
// --- post-MVP glossary terms (ADR 0034): the Codex, also reachable from Settings ---
import { CodexWindow } from '../codex/codex-window';
import { TutorialSection } from './settings-tutorial';

// --- assets v2: the art set (ADR 0036) ---
const ART_SET_LABELS = [
  { set: 'v2', label: 'Painted', title: 'The painted gothic set; anything it lacks is drawn in the old art' },
  { set: 'legacy', label: 'Classic', title: 'The original pixel art drawn in code' },
] as const;

const SOUND_SET_LABELS = [
  { set: 'v2', label: 'Remastered', title: 'The recorded gothic score and effects; anything they lack plays the old synth' },
  { set: 'legacy', label: 'Classic', title: 'The original music and effects synthesized in code' },
] as const;

const BUSES: { bus: AudioBus; label: string }[] = [
  { bus: 'master', label: 'Master volume' },
  { bus: 'music', label: 'Music' },
  { bus: 'sfx', label: 'Effects' },
];

function Slider(props: { testid: string; label: string; value: number; onChange: (v: number) => void; onCommit?: () => void }) {
  return (
    <label class="ds-field">
      <span class="ds-label">{props.label}</span>
      <span class="ds-row">
        <input
          class="ds-range"
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(props.value * 100)}
          data-testid={props.testid}
          onInput={(e) => props.onChange(Number(e.currentTarget.value) / 100)}
          onChange={props.onCommit}
        />
        <span class="ds-caps" style={{ width: '22px', textAlign: 'right' }} data-testid={`${props.testid}-value`}>
          {Math.round(props.value * 100)}
        </span>
      </span>
    </label>
  );
}

/** Settings: volumes, gore level, screen shake, default combat speed (GDD §11). Persisted on every change. */
export function SettingsScreen({ params }: ScreenProps) {
  const s = settings.value;
  // --- post-MVP controller support and input rebinding: a Controls tab beside the general settings (ADR 0033) ---
  // --- post-MVP tutorial: a Tutorial tab (hints switch, replay; ADR 0035) ---
  const [tab, setTab] = useState<'general' | 'controls' | 'tutorial'>(params['tab'] === 'controls' ? 'controls' : params['tab'] === 'tutorial' ? 'tutorial' : 'general');
  const tabs = (
    <Tabs
      testid="settings-tab"
      tabs={[
        { id: 'general', label: 'General' },
        { id: 'controls', label: 'Controls' },
        { id: 'tutorial', label: 'Tutorial' },
      ]}
      active={tab}
      onChange={setTab}
    />
  );
  const [codex, setCodex] = useState(false);
  if (tab === 'tutorial') {
    return (
      <div class="ds-screen ds-center">
        <Panel title="Settings" testid="settings-panel" style={{ width: '250px' }}>
          {tabs}
          <TutorialSection />
          <div class="ds-row ds-between">
            <span />
            <Button testid="settings-back" variant="primary" sound="close" onClick={() => back()}>
              Done
            </Button>
          </div>
        </Panel>
      </div>
    );
  }
  if (tab === 'controls') {
    return (
      <div class="ds-screen ds-center">
        <Panel title="Settings" testid="settings-panel" style={{ width: '440px' }}>
          {tabs}
          <ControlsSection />
          <div class="ds-row ds-between ds-controls__foot">
            <span />
            <Button testid="settings-back" variant="primary" sound="close" onClick={() => back()}>
              Done
            </Button>
          </div>
        </Panel>
      </div>
    );
  }
  return (
    <div class="ds-screen ds-center">
      <Panel title="Settings" testid="settings-panel" style={{ width: '250px' }}>
        {tabs}
        <div class="ds-col">
          {BUSES.map(({ bus, label }) => (
            <Slider
              key={bus}
              testid={`settings-volume-${bus}`}
              label={label}
              value={s.volume[bus]}
              onChange={(v) => updateSettings({ volume: { [bus]: v } })}
              onCommit={() => audio.sfx('coins')}
            />
          ))}
          <div class="ds-divider" />
          <div class="ds-field">
            <span class="ds-label">Gore</span>
            <span class="ds-row">
              {GORE_LEVELS.map((level) => (
                <Button key={level} testid={`settings-gore-${level}`} size="small" selected={s.gore === level} onClick={() => updateSettings({ gore: level })}>
                  {level}
                </Button>
              ))}
            </span>
          </div>
          <div class="ds-field">
            <span class="ds-label">Art</span>
            {/* the set the game is DRAWN with: the setting, or a `?art=` link's choice for this session — which the
                player's own click ends (and saves over) */}
            <span class="ds-row" data-testid="settings-art" data-art={artSetInUse.value} data-override={artOverride.value ?? ''}>
              {ART_SET_LABELS.map(({ set, label, title }) => (
                <Button key={set} testid={`settings-art-${set}`} size="small" selected={artSetInUse.value === set} title={title} onClick={() => chooseArtSet(set)}>
                  {label}
                </Button>
              ))}
            </span>
          </div>
          {artOverride.value !== null && (
            <span class="ds-caps" data-testid="settings-art-override" title="The link you opened asked for this art set. Pick one here to make it yours.">
              from the link, this session only
            </span>
          )}
          <div class="ds-field">
            <span class="ds-label">Sound</span>
            {/* the set the game PLAYS: the setting, or a `?sound=` link's choice for this session (ADR 0037) */}
            <span class="ds-row" data-testid="settings-sound" data-sound={soundSetInUse.value} data-override={soundOverride.value ?? ''}>
              {SOUND_SET_LABELS.map(({ set, label, title }) => (
                <Button key={set} testid={`settings-sound-${set}`} size="small" selected={soundSetInUse.value === set} title={title} onClick={() => chooseSoundSet(set)}>
                  {label}
                </Button>
              ))}
            </span>
          </div>
          {soundV2Unsupported.value && soundSetInUse.value === 'v2' && (
            <span class="ds-caps" data-testid="settings-sound-unsupported" title="This browser cannot play the remastered files (Ogg Opus); it plays the classic sound instead.">
              Remastered is not supported by this browser — playing Classic
            </span>
          )}
          {soundOverride.value !== null && (
            <span class="ds-caps" data-testid="settings-sound-override" title="The link you opened asked for this sound set. Pick one here to make it yours.">
              from the link, this session only
            </span>
          )}
          <Slider testid="settings-shake" label="Screen shake" value={s.screenShake} onChange={(v) => updateSettings({ screenShake: v })} />
          <div class="ds-field">
            <span class="ds-label">Combat speed</span>
            <span class="ds-row">
              {COMBAT_SPEEDS.map((speed) => (
                <Button key={speed} testid={`settings-speed-${speed}`} size="small" selected={s.combatSpeed === speed} onClick={() => updateSettings({ combatSpeed: speed })}>
                  {speed}x
                </Button>
              ))}
            </span>
          </div>
          <div class="ds-divider" />
          <div class="ds-row ds-between">
            <Button testid="settings-reset" onClick={() => resetSettings({ keepControls: true })}>
              Defaults
            </Button>
            <Button testid="settings-codex" onClick={() => setCodex(true)}>
              Codex
            </Button>
            <Button testid="settings-back" variant="primary" sound="close" onClick={() => back()}>
              Done
            </Button>
          </div>
        </div>
      </Panel>
      <CodexWindow open={codex} onClose={() => setCodex(false)} />
    </div>
  );
}
