// Every Ossuary creature model, in gallery order.

import type { CreatureModel } from './kit/model';
import { ghoul } from './ghoul';
import { boneThrall, skeletonArcher, skeletonSoldier } from './skeletons';

export const MODELS: readonly CreatureModel[] = [skeletonSoldier, skeletonArcher, ghoul, boneThrall];
