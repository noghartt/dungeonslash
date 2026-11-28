# ADR 0006: Body-part health, persistent wounds, stress and traumas

* Status: accepted
* Date: 2026-11-28

## Context

The design wants Tarkov/Darkest-Dungeon style character damage: losing body parts, blindness, trauma.

## Decision

* HP is tracked per body part (`head, torso, armL, armR, legL, legR`) with eye states on the head. Rules in
  GDD §4. Head/torso at 0 → Death's Door; limbs at 0 → mangled; severing on big hits to mangled limbs.
* Wounds that outlive a fight are stored on the hero (`wounds[]`) and need items or the Surgeon.
* Stress 0–200 with resolve checks at 100 (affliction/virtue) and heart attack at 200.
* Traumas (quirks) are persistent modifiers with IDs, cured at the Chapel.
* Enemies use the same body-part model with per-body-plan part lists (`humanoid, beast, swarm, amorphous, boss`)
  so the renderer can dismember them.

## Consequences

* Stats must be recomputed from (attributes, equipment, tree, wounds, traumas, statuses); `sim/stats` owns the
  aggregation and every system feeds modifiers into it.
* The renderer needs per-part damage/sever events and draws missing parts.
