/**
 * Player settings (GDD §11): volumes, gore level, screen shake, default combat speed. Kept in their own
 * storage key, independent of the save, so a new game or `?fresh=1` does not reset them.
 *
 * Read `settings.value` (a signal); change with `updateSettings(patch)`, which sanitises, persists and pushes
 * the volumes to the audio port. Renderers read `settings.value.gore` / `.screenShake` each time they spawn FX.
 */
import { computed, signal } from '@preact/signals';
import { clamp01 } from '../core/math';
import { createSaveManager } from '../core/save';
import type { KeyValueStorage, SaveManager } from '../core/save';
import { COMBAT_SPEEDS, GORE_LEVELS } from '../data/ids';
import type { CombatSpeed, GoreLevel } from '../data/ids';
import { SETTINGS_VERSION, defaultSettings } from '../sim/defaults';
import type { Settings } from '../sim/types';
import { audio } from './audio-port';
import { sanitizeControls } from './input/actions';
import { ART_SETS, DEFAULT_ART_SET, type ArtSet } from '../render/v2/types';
import { sanitizeTutorial } from './tutorial-progress';

export const SETTINGS_KEY = 'ds.settings';

export const settings = signal<Settings>(defaultSettings());

/**
 * assets v2 (ADR 0036): the art set a settings object asks for. The field is optional and stored only when it is
 * not the default, so settings written before it existed (and `defaultSettings()`) mean `v2`.
 */
export function artSetOf(s: Pick<Settings, 'artSet'> = settings.value): ArtSet {
  return s.artSet ?? DEFAULT_ART_SET;
}

/**
 * `?art=legacy|v2`: an art set for THIS SESSION only, over the player's setting (screenshots, tools); null: none.
 * It is shown for what it is — the Art control displays the set in use — and the player's own click ends it.
 */
export const artOverride = signal<ArtSet | null>(null);

/** The art set the game is drawn with: the session's override, else the player's setting (else the default). */
export const artSetInUse = computed<ArtSet>(() => artOverride.value ?? artSetOf(settings.value));

/** The player picks an art set in the settings: it is saved, and a session override from the link is over. */
export function chooseArtSet(set: ArtSet): Settings {
  artOverride.value = null;
  return updateSettings({ artSet: set });
}

/** assets v2 (ADR 0037): the sound sets; absent from the settings = `v2`, like the art. */
export type SoundSet = NonNullable<Settings['soundSet']>;
export const SOUND_SETS: readonly SoundSet[] = ['legacy', 'v2'];
export const DEFAULT_SOUND_SET: SoundSet = 'v2';

/** The sound set a settings object asks for (stored only when it is not the default). */
export function soundSetOf(s: Pick<Settings, 'soundSet'> = settings.value): SoundSet {
  return s.soundSet ?? DEFAULT_SOUND_SET;
}

/** `?sound=legacy|v2`: a sound set for THIS SESSION only, over the player's setting (like `?art=`); null: none. */
export const soundOverride = signal<SoundSet | null>(null);

/** The sound set the game plays: the session's override, else the player's setting (else the default). */
export const soundSetInUse = computed<SoundSet>(() => soundOverride.value ?? soundSetOf(settings.value));

/** The player picks a sound set in the settings: it is saved, and a session override from the link is over. */
export function chooseSoundSet(set: SoundSet): Settings {
  soundOverride.value = null;
  return updateSettings({ soundSet: set });
}

const num = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? clamp01(value) : fallback);

/** Any input → valid settings; unknown or broken fields fall back to the defaults. */
export function sanitizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as { volume?: Record<string, unknown>; gore?: unknown; screenShake?: unknown; combatSpeed?: unknown; controls?: unknown; tutorial?: unknown; artSet?: unknown; soundSet?: unknown };
  const volume = typeof r.volume === 'object' && r.volume !== null ? r.volume : {};
  // --- post-MVP controller support and input rebinding: optional, absent = default bindings (ADR 0033) ---
  const controls = sanitizeControls(r.controls);
  // --- post-MVP tutorial: tours and hints seen, hints switch; optional, absent = nothing seen (ADR 0035) ---
  const tutorial = sanitizeTutorial(r.tutorial);
  // --- assets v2: the art set; optional, absent (or anything unknown) = the default set (ADR 0036) ---
  const artSet = (ART_SETS as readonly unknown[]).includes(r.artSet) && r.artSet !== DEFAULT_ART_SET ? (r.artSet as ArtSet) : undefined;
  // --- assets v2: the sound set; optional, absent (or anything unknown) = the default set (ADR 0037) ---
  const soundSet = (SOUND_SETS as readonly unknown[]).includes(r.soundSet) && r.soundSet !== DEFAULT_SOUND_SET ? (r.soundSet as SoundSet) : undefined;
  return {
    ...(artSet ? { artSet } : {}),
    ...(soundSet ? { soundSet } : {}),
    ...(controls ? { controls } : {}),
    ...(tutorial ? { tutorial } : {}),
    version: SETTINGS_VERSION,
    volume: {
      master: num(volume['master'], d.volume.master),
      music: num(volume['music'], d.volume.music),
      sfx: num(volume['sfx'], d.volume.sfx),
    },
    gore: (GORE_LEVELS as readonly unknown[]).includes(r.gore) ? (r.gore as GoreLevel) : d.gore,
    screenShake: num(r.screenShake, d.screenShake),
    combatSpeed: (COMBAT_SPEEDS as readonly unknown[]).includes(r.combatSpeed) ? (r.combatSpeed as CombatSpeed) : d.combatSpeed,
  };
}

let manager: SaveManager<Settings> | null = null;

function saver(storage?: KeyValueStorage): SaveManager<Settings> {
  if (!manager || storage) {
    manager = createSaveManager<Settings>({
      key: SETTINGS_KEY,
      version: SETTINGS_VERSION,
      ...(storage ? { storage } : {}),
    });
  }
  return manager;
}

/** Push the settings that have an effect outside the UI (audio volumes). */
export function applySettings(s: Settings = settings.value): void {
  audio.setVolume('master', s.volume.master);
  audio.setVolume('music', s.volume.music);
  audio.setVolume('sfx', s.volume.sfx);
  audio.setSoundSet?.(soundOverride.peek() ?? soundSetOf(s));
}

/** Load from storage (defaults when absent or unreadable) and apply. Pass a storage in tests. */
export function loadSettings(storage?: KeyValueStorage): Settings {
  const loaded = saver(storage).load();
  settings.value = sanitizeSettings(loaded.ok ? loaded.data : null);
  applySettings();
  return settings.value;
}

export type SettingsPatch = Partial<Omit<Settings, 'volume' | 'version'>> & { volume?: Partial<Settings['volume']> };

/** Merge a patch, sanitise, persist, apply. */
export function updateSettings(patch: SettingsPatch): Settings {
  const current = settings.value;
  settings.value = sanitizeSettings({ ...current, ...patch, volume: { ...current.volume, ...patch.volume } });
  saver().save(settings.value);
  applySettings();
  return settings.value;
}

/**
 * Back to the defaults; `keepControls` keeps the rebound inputs (the General tab's Defaults button). What the
 * tutorial has shown is progress, not a preference: it is always kept (Settings → Tutorial → Replay resets it).
 */
export function resetSettings(opts: { keepControls?: boolean } = {}): Settings {
  const controls = opts.keepControls ? settings.value.controls : undefined;
  const tutorial = settings.value.tutorial;
  // the art and sound sets are preferences like the volumes: Defaults puts them back to the default sets (absent)
  settings.value = { ...defaultSettings(), ...(controls ? { controls } : {}), ...(tutorial ? { tutorial } : {}) };
  saver().save(settings.value);
  applySettings();
  return settings.value;
}
