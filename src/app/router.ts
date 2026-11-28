/**
 * Screen router: which GDD §11 screen is shown, with string params, mirrored in the URL hash
 * (`#/shop?building=market`) so a screen can be linked, reloaded and screenshot by `pnpm smoke '#/village'`.
 *
 * This module only holds the route and the hash format. WHETHER a screen may be shown is decided by the flow
 * guards in src/app/game.ts — UI code calls `navigate` / `back` from there, not `setRoute`.
 *
 * Params per screen (all optional strings):
 *   shop        building: market | smithy | apothecary | scriptorium | chapel | surgeon | peddler
 *   character   tab: equipment | body | stats | traumas | scrolls | tactics
 *   settings    —      (others take none)
 */
import { signal } from '@preact/signals';
import { isScreenId } from '../data/ids';
import type { ScreenId } from '../data/ids';

export type RouteParams = Record<string, string>;

export interface Route {
  screen: ScreenId;
  params: RouteParams;
}

/** Props every screen component receives. */
export interface ScreenProps {
  params: RouteParams;
}

export const route = signal<Route>({ screen: 'title', params: {} });

/** Low-level: show a screen without any guard. */
export function setRoute(screen: ScreenId, params: RouteParams = {}): Route {
  const next: Route = { screen, params: { ...params } };
  const current = route.peek();
  if (current.screen !== next.screen || formatRoute(current) !== formatRoute(next)) route.value = next;
  return route.peek();
}

/** `{ screen: 'shop', params: { building: 'market' } }` → `#/shop?building=market`. Params are sorted. */
export function formatRoute(r: Route): string {
  const keys = Object.keys(r.params).sort();
  const query = keys.map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(r.params[k] ?? '')}`).join('&');
  return `#/${r.screen}${query ? `?${query}` : ''}`;
}

/** Parse a location hash; null when it names no known screen (including the empty hash). */
export function parseRoute(hash: string): Route | null {
  const text = hash.replace(/^#\/?/, '');
  if (!text) return null;
  const [path = '', query = ''] = text.split('?', 2);
  const screen = path.replace(/\/+$/, '');
  if (!isScreenId(screen)) return null;
  const params: RouteParams = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = safeDecode(eq < 0 ? pair : pair.slice(0, eq));
    if (key) params[key] = safeDecode(eq < 0 ? '' : pair.slice(eq + 1));
  }
  return { screen, params };
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}
