/** The Codex as a character-screen tab (collected by src/ui/screens/character.tsx; ADR 0034). */
import type { CharacterTabDef } from '../character/tabs';
import { Codex } from './codex';

function CodexTab() {
  return <Codex testid="codex" />;
}

export const characterTab: CharacterTabDef = { id: 'codex', label: 'Codex', order: 60, Component: CodexTab };
