// Every Ossuary creature model, in gallery order.

import type { CreatureModel } from './kit/model';
import { cryptAcolyte } from './acolyte';
import { choirOfTeeth } from './choir';
import { boneWarden } from './bone-warden';
import { ghoul } from './ghoul';
import { graveKnight } from './grave-knight';
import { mimic } from './mimic';
import { ratMother } from './rat-mother';
import { boneRatSwarm } from './rat-swarm';
import { boneThrall, skeletonArcher, skeletonSoldier } from './skeletons';

export const MODELS: readonly CreatureModel[] = [skeletonSoldier, skeletonArcher, ghoul, boneRatSwarm, cryptAcolyte, graveKnight, mimic, boneThrall, boneWarden, ratMother, choirOfTeeth];
