/**
 * Shared view state of the level map between the canvas scene (draws) and the screen (hit buttons, scrolling):
 * where the scroll sits on the stage and how far it is scrolled, and which node the pointer is over.
 */
import { signal } from '@preact/signals';
import type { RoomId } from '../../../sim/types';
import { CHART } from './model';
import { PARCH_PAD } from './draw';

/** Where the unrolled part of the scroll is on the 640×360 stage. */
export const MAP_VIEW = {
  /** left edge of the parchment */
  x: Math.round((640 - (CHART.w + PARCH_PAD * 2)) / 2),
  /** chart x 0 on the stage */
  chartX: Math.round((640 - (CHART.w + PARCH_PAD * 2)) / 2) + PARCH_PAD,
  /** top / bottom of the visible parchment (the rollers sit just outside) */
  top: 34,
  bottom: 346,
  get h(): number {
    return this.bottom - this.top;
  },
} as const;

export interface MapViewState {
  /** chart y at the top of the view */
  scroll: number;
  hover: RoomId | null;
  /** run id + depth the scroll belongs to (a new level re-centres) */
  key: string;
}

export const mapView = signal<MapViewState>({ scroll: 0, hover: null, key: '' });

export function setMapView(patch: Partial<MapViewState>): void {
  mapView.value = { ...mapView.peek(), ...patch };
}
