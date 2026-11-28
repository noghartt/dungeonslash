/**
 * Screen registry: one component per GDD §11 screen, one file per screen in src/ui/screens/.
 * Phase 3 UI workers replace the placeholder FILES (keeping the export name and `ScreenProps`); this table and
 * the router do not change.
 */
import type { FunctionComponent } from 'preact';
import type { ScreenId } from '../data/ids';
import { AftermathScreen } from '../ui/screens/aftermath';
import { BattleScreen } from '../ui/screens/battle';
import { CharacterScreen } from '../ui/screens/character';
import { DeathScreen } from '../ui/screens/death';
import { DungeonSelectScreen } from '../ui/screens/dungeon-select';
import { ExtractionScreen } from '../ui/screens/extraction';
import { LevelMapScreen } from '../ui/screens/level-map';
import { RoomScreen } from '../ui/screens/room';
import { SettingsScreen } from '../ui/screens/settings';
import { ShopScreen } from '../ui/screens/shop';
import { StashScreen } from '../ui/screens/stash';
import { TitleScreen } from '../ui/screens/title';
import { TreeScreen } from '../ui/screens/tree';
import { VillageScreen } from '../ui/screens/village';
import type { ScreenProps } from './router';

export const SCREEN_COMPONENTS: Record<ScreenId, FunctionComponent<ScreenProps>> = {
  title: TitleScreen,
  village: VillageScreen,
  character: CharacterScreen,
  stash: StashScreen,
  shop: ShopScreen,
  tree: TreeScreen,
  dungeon_select: DungeonSelectScreen,
  level_map: LevelMapScreen,
  room: RoomScreen,
  battle: BattleScreen,
  aftermath: AftermathScreen,
  death: DeathScreen,
  extraction: ExtractionScreen,
  settings: SettingsScreen,
};
