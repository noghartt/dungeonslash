/**
 * Shared view state of the level map between the canvas scene (draws) and the screen (hit buttons, tooltips):
 * which node the pointer is over. The whole level is visible at once (no scrolling).
 */
import { signal } from '@preact/signals';
import type { RoomId } from '../../../sim/types';

export interface MapViewState {
  hover: RoomId | null;
}

export const mapView = signal<MapViewState>({ hover: null });

export function setMapView(patch: Partial<MapViewState>): void {
  mapView.value = { ...mapView.peek(), ...patch };
}
