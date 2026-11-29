// Death at the smallest screen (640×360) with the debt already at its cap and an empty Vault: the longest receipt
// (the patching written off, debt 300 / 300). Every line must fit; the Wake button must be on screen.
import { deathScenario } from './run-lib/death.mjs';

export const description = 'run-death-capped: death at 640×360 with debt at DEBT_CAP — receipt says written off, Wake stays on screen, half the pouch coins repay';
export const timeoutMs = 120000;
export const viewport = { width: 640, height: 360 };

export const run = (t) => deathScenario(t, { gold: 0, debt: 300 });
