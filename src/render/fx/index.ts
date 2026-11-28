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
 *
 * Integration details:
 * - `look.combatants = combatState.combatants`: fluidFor uses creature defs/tags, not an
 *   instance-id string. Optional `fluid(id)` handles unusual fluids (bile/ghost/no blood).
 * - Play descriptors at release/impact markers, not when the entire sim event batch arrives.
 *   AtJoint.{x,y} = victim's wound, {sx,sy} = attacking hand/muzzle, feet = victim's depth.
 *   Provide detach: () => victim.detach(part); use the current actor anchor + returned
 *   offset if resolving a launch yourself (`fx.detach(gib, rootX, feet, facingSign)`).
 * - For generated rooms pass `masks: backdrop` into the constructor. Mask checks happen at
 *   stamp time, not every draw. width/height default to 640/360; cropped surfaces must
 *   specify both. Persistent marks are flattened into a single room-sized albedo plane;
 *   decalCap limits only the number of pools that can still be growing. If that budget
 *   fills, the oldest pool finishes growing immediately and stays baked into the room.
 * - atmosphere uses stage-pixel fixture anchors; filter for lit fixtures at the current
 *   meter value. Set fixturesLitByRoom if the backdrop already paints and lights flames.
 *   Draw its foreground silhouettes after the FX glow pass. lightingPreset accepts either
 *   a light band or the numeric meter; the latter preserves continuity between bands.
 * - Manual emitters: spray, mist, boneShatter, fountain, mark, gib, corpseExplosion,
 *   impact, cast, status, summon, caption, afterimage. Call mark('footprint',...) when an
 *   actor steps in blood. Use `status(actorId+':'+statusId,null)` to stop a status loop.
 * - Reproducible timing probes in ./bench.ts: benchmarkFx() excludes lighting/present;
 *   benchmarkBattle() includes room compose + LightMap.render/apply + quantize at 640×360.
 */
export * from './system';
export * from './events';
/** Bespoke spell release; copy all destination joint positions into origin.targets once,
 * and pass the actor sprite + floor pivot for the umbral dissolve/afterimage. Pass
 * fx.actorOpacity(rootX, feet) into the actor blit coverage during that signature.
 * fx.signature accepts signatureSkills and phase_change/vicar_transform/boss_death too.
 * While a skill's own signature is painting a weapon, set EventLook.signatureActive for
 * its primary damage event to avoid a second generic arc. All scene coordinates are px.
 */
export { spellFx } from './signatures';
export {
  signatureSkills,
  signatureDuration,
  isSignatureSkill,
  type SignatureId,
  type SignatureOrigin,
  type Aim,
} from './sequence-types';
export { lightingPreset, flickerAt, type Atmosphere, type Fixture } from './air';
export type { Fluid, PartImage, Mark } from './decals';
export { spells, type Element, type Delivery } from './spells';
