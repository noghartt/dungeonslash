// Death at 1280×720 with a nearly empty Vault: the fee is partly paid, the rest becomes debt. Body in run-lib/death.mjs.
import { deathScenario } from './run-lib/death.mjs';

export const description = "run-death: a doomed fight, You Died with cause/lost/pouch/trauma and the Gravedigger's fee/debt, only the pouch survives, back to the village";
export const timeoutMs = 120000;

export const run = (t) => deathScenario(t, { gold: 10, debt: 0 });
