/** Room-local, deterministic pixel FX. All coordinates in 640×360 stage pixels, time in ms.
 * Allocate one FxSystem per room with {seed,gore,screenShake,floorY}; dispose it on room exit.
 * Call update(realDt) even during hit-stop; advance actor/action clocks by dt*timeScale.
 * drawBack(albedo), draw actors (flash on victim), drawFront(albedo); appendLights(lights),
 * LightMap.render(lights,time).apply(albedo,mask); drawGlow(lit), quantize and present with
 * the integer shake offset. UI is drawn last and does not shake. Do not bake dynamic FX
 * into the room's static buffers. Named combat cues are translated without touching the sim:
 * for (const d of fxForCombatEvent(event, look)) playFx(fx,d,locate(d.actor,d.target,d.part)).
 * Spray direction uses radians; gib/impact directions are facing signs. Set atmosphere per room;
 * supply fresh actorXs and status positions on movement. Cheap fixed 10ms particle substeps.
 */
export * from './system';
export * from './events';
export { lightingPreset, flickerAt, type Atmosphere, type Fixture } from './air';
export type { Fluid, PartImage, Mark } from './decals';
export { spells, type Element, type Delivery } from './spells';
