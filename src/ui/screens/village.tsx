/**
 * Gravenhold hub screen (GDD §10): night village canvas scene (`render/env` Gravenhold) with 8 silhouette-polygon
 * clickable buildings, gold-rim hover states, floating nameplate & ground sign, hero summary panel, navigation bar,
 * notice strip, accessible building dock and keyboard shortcuts (C, T, Esc).
 *
 * Touch (no hover): the first tap on a building picks it (gold rim, nameplate) and the nameplate offers its action
 * as a button (`village-plate-enter`); a second tap on the same building enters it. The dock buttons act at once.
 */
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { game, navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { artSetInUse, settings } from '../../app/settings';
import { state as stateSignal } from '../../app/store';
import { isAction } from '../../app/input/bindings';
import { uiSound } from '../../app/ui-sound';
import { replayTutorial, tutorialEnabled } from '../../app/tutorial';
import { clamp } from '../../core/math';
import { VIEW_H, VIEW_W } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import { getVillageArt, getVillageLayout, type VillageBuilding } from '../../render/scenes/village';
import { Button, clickFromTouch, focusFromTouch, hintSuffix, hintText, inputKind, isTouch, pressGesture } from '../base';
import { BUILDING_META, HeroSummary, STREET_ORDER, buildingAlert, buildVillageNotices, openBuilding, registerVillageScene, villageHovered } from '../village';
import { checkTriggers } from '../tutorial';
import '../village/village.css';

// Register the Gravenhold canvas scene as soon as this screen module loads (before boot's pickScene runs).
registerVillageScene();

/** The hovered building was picked by a finger (its nameplate then carries the enter button). */
const touchPick = signal(false);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function toLocalClipPath(b: VillageBuilding): string {
  const { x, y } = b.rect;
  const pts = b.polygon.map(([px, py]) => `${px - x}px ${py - y}px`).join(', ');
  return `polygon(${pts})`;
}

function visibleBaseY(b: VillageBuilding, x: number, hit: (px: number, py: number) => BuildingId | null): number {
  let bottom = b.rect.y + Math.floor(b.rect.h / 2);
  for (let y = b.rect.y; y < b.rect.y + b.rect.h; y++) {
    if (hit(x, y) === b.id) bottom = y;
  }
  return bottom;
}

function alertPipPos(b: VillageBuilding): { x: number; y: number } {
  // Front-row buildings anchor near their door; back-row spires anchor on their visible upper facade.
  if (b.door.y >= 260) {
    return { x: b.door.x + 10, y: b.door.y - 18 };
  }
  return {
    x: b.rect.x + Math.floor(b.rect.w / 2) - 3,
    y: b.rect.y + Math.floor(b.rect.h / 2) - 3,
  };
}

export function VillageScreen(_props: ScreenProps) {
  const s = stateSignal.value;
  const h = s.hero;
  const hovered = villageHovered.value;
  const art = getVillageArt();
  const layout = getVillageLayout();
  const hotspotLayerRef = useRef<HTMLDivElement>(null);

  const setHover = (next: BuildingId | null, touch = false): void => {
    if (touchPick.peek() !== touch) touchPick.value = touch && next !== null;
    if (villageHovered.peek() === next) return;
    villageHovered.value = next;
    if (next) uiSound('hover');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('.ds-modal')) return;
      if (isAction(event, 'character')) {
        event.preventDefault();
        uiSound('open');
        navigate('character');
      } else if (isAction(event, 'tree')) {
        event.preventDefault();
        uiSound('open');
        navigate('tree');
      } else if (isAction(event, 'back')) {
        event.preventDefault();
        uiSound('open');
        navigate('settings');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    // a press anywhere but a building drops a finger's pick
    const onDown = (event: PointerEvent): void => {
      if (!touchPick.peek() || !isTouch(event)) return;
      const t = event.target as Element | null;
      if (t?.closest('.ds-village__hotspot, .ds-village__plate')) return;
      setHover(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onDown, true);
      villageHovered.value = null;
      touchPick.value = false;
    };
  }, []);

  const toViewPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const layer = hotspotLayerRef.current;
    if (!layer) return null;
    const rect = layer.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW_W,
      y: ((clientY - rect.top) / rect.height) * VIEW_H,
    };
  };

  const notices = buildVillageNotices(s);
  const hoveredMeta = hovered ? BUILDING_META[hovered] : null;
  const hoveredRect = hovered ? art.rects[hovered] : null;
  const hoveredLayout = hovered ? layout.find((b) => b.id === hovered) ?? null : null;
  const hoveredAlert = hovered ? buildingAlert(s, hovered) : null;

  return (
    <div class="ds-screen ds-village" data-testid="village-screen">
      {/* Interactive canvas building hotspots (back-to-front paint order, silhouette hit polygons) */}
      <div
        ref={hotspotLayerRef}
        class="ds-village__hotspots"
        data-testid="village-hotspots"
        onPointerMove={(event) => {
          if (isTouch(event)) return;
          const pt = toViewPoint(event.clientX, event.clientY);
          if (!pt) return;
          setHover(art.hit(pt.x, pt.y));
        }}
        onPointerLeave={(event) => {
          if (!isTouch(event)) setHover(null);
        }}
      >
        {layout.map((b) => {
          const meta = BUILDING_META[b.id];
          return (
            <button
              key={b.id}
              type="button"
              class="ds-village__hotspot"
              data-testid={`village-hotspot-${b.id}`}
              aria-label={`${meta.name}: ${meta.service}`}
              style={{
                left: `${b.rect.x}px`,
                top: `${b.rect.y}px`,
                width: `${b.rect.w}px`,
                height: `${b.rect.h}px`,
                clipPath: toLocalClipPath(b),
              }}
              onFocus={() => {
                if (!focusFromTouch()) setHover(b.id);
              }}
              onBlur={() => {
                if (villageHovered.peek() === b.id && !touchPick.peek()) setHover(null);
              }}
              onPointerDown={(event) => {
                // first tap picks the building under the finger, a second tap on it enters
                pressGesture(event, {
                  onTap: (x, y) => {
                    const pt = toViewPoint(x, y);
                    const hit = (pt ? art.hit(pt.x, pt.y) : null) ?? b.id;
                    if (villageHovered.peek() === hit && touchPick.peek()) {
                      uiSound('click');
                      openBuilding(hit);
                    } else setHover(hit, true);
                  },
                });
              }}
              onClick={(event) => {
                // a finger's tap was answered on pointerup (above)
                if (clickFromTouch(event)) return;
                const pt = event.detail > 0 ? toViewPoint(event.clientX, event.clientY) : null;
                const hit = pt ? art.hit(pt.x, pt.y) : null;
                uiSound('click');
                openBuilding(hit ?? b.id);
              }}
            />
          );
        })}
      </div>

      {/* Building attention pips rendered outside clipped polygons so back-row spires stay visible */}
      <div class="ds-village__pips" aria-hidden="true">
        {layout.map((b) => {
          const alert = buildingAlert(s, b.id);
          if (!alert) return null;
          const pos = alertPipPos(b);
          return (
            <span
              key={b.id}
              class={`ds-village__building-pip ${alert.kind !== 'danger' ? `ds-village__building-pip--${alert.kind}` : ''}`}
              data-testid={`village-hotspot-alert-${b.id}`}
              style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
            />
          );
        })}
      </div>

      {/* Floating building nameplate and street sign anchored to the hovered / focused building */}
      {hoveredMeta && hoveredRect && hoveredLayout && (() => {
        const plateW = 176;
        const centerX = hoveredRect.labelX;
        let plateLeft = clamp(centerX - Math.floor(plateW / 2), 6, VIEW_W - plateW - 6);
        if (centerX >= 230 && plateLeft < 234) {
          plateLeft = 234;
        }
        const underHero = plateLeft < 234;
        const minBottom = underHero ? 168 : notices.length > 0 ? 114 : 90;
        const plateTop = clamp(hoveredRect.labelY + 2, minBottom, 224);
        const caretX = clamp(centerX - plateLeft, 10, plateW - 10);
        const isFrontRow = hoveredLayout.door.y >= 260;
        const signX = isFrontRow ? hoveredLayout.door.x : centerX;
        const signY = isFrontRow ? hoveredLayout.door.y + 6 : visibleBaseY(hoveredLayout, centerX, art.hit) + 2;
        return (
          <>
            <div
              class="ds-village__plate"
              data-testid="village-plate"
              data-building={hoveredMeta.id}
              style={{
                left: `${plateLeft}px`,
                top: `${plateTop}px`,
                width: `${plateW}px`,
              }}
            >
              <div class="ds-village__plate-head">
                <span class="ds-heading ds-village__plate-name">{hoveredMeta.name}</span>
                {hoveredAlert && (
                  <span class={`ds-village__plate-alert ${hoveredAlert.kind !== 'danger' ? `ds-village__plate-alert--${hoveredAlert.kind}` : ''}`}>
                    {hoveredAlert.text}
                  </span>
                )}
              </div>
              <div class="ds-village__plate-desc">{hoveredMeta.service}</div>
              {touchPick.value ? (
                <Button testid="village-plate-enter" size="small" variant="primary" class="ds-village__plate-enter" onClick={() => openBuilding(hoveredMeta.id)}>
                  {hoveredMeta.actionHint}
                </Button>
              ) : (
                <div class="ds-label ds-village__plate-hint">{hoveredMeta.actionHint}</div>
              )}
              <span class="ds-village__plate-caret" style={{ left: `${caretX}px` }} aria-hidden="true" />
            </div>
            <div
              class="ds-village__ground-label"
              data-testid="village-ground-label"
              style={{
                left: `${clamp(signX, 46, VIEW_W - 46)}px`,
                top: `${signY}px`,
              }}
            >
              {hoveredMeta.name}
            </div>
          </>
        );
      })()}

      {/* HUD overlay */}
      <div class="ds-village__hud">
        {h && <HeroSummary hero={h} village={s.village} gore={settings.value.gore} permadeath={s.mode === 'permadeath'} skyline={artSetInUse.value === 'v2'} />}

        <nav class="ds-village__nav" data-testid="nav">
          <Button testid="nav-character" size="small" title={`Character sheet, gear, body & tactics${hintSuffix('character')}`} onClick={() => navigate('character')}>
            {inputKind.value === 'touch' || !hintText('character') ? 'Hero' : `Hero [${hintText('character')}]`}
          </Button>
          <Button testid="nav-tree" size="small" title={`Passive skill tree${hintSuffix('tree')}`} onClick={() => navigate('tree')}>
            <span>{inputKind.value === 'touch' || !hintText('tree') ? 'Tree' : `Tree [${hintText('tree')}]`}</span>
            {h && h.skillPoints > 0 && (
              <span class="ds-village__badge" data-testid="village-tree-badge">
                +{h.skillPoints}
              </span>
            )}
          </Button>
          <Button testid="nav-settings" size="small" title={`Audio, gore & combat settings${hintSuffix('back')}`} onClick={() => navigate('settings')}>
            Settings
          </Button>
          {/* post-MVP tutorial (ADR 0035): the first tour again, here and now */}
          {tutorialEnabled.value && (
            <Button
              testid="nav-tutorial"
              size="small"
              title="Replay the tutorial"
              onClick={() => {
                replayTutorial();
                checkTriggers();
              }}
            >
              ?
            </Button>
          )}
          <Button testid="village-quit" size="small" sound="close" title="Return to title screen" onClick={() => game.quitToTitle()}>
            Title
          </Button>
        </nav>

        {notices.length > 0 && (
          <div class="ds-village__notices" data-testid="village-notices">
            {notices.map((n) => (
              <button
                key={n.id}
                type="button"
                class={`ds-village-notice ds-village-notice--${n.tone}`}
                data-testid={`village-notice-${n.id}`}
                title={n.detail ?? n.text}
                onClick={() => {
                  if (n.building) {
                    uiSound('click');
                    openBuilding(n.building);
                  }
                }}
              >
                {n.text}
              </button>
            ))}
          </div>
        )}

        {/* Accessible list of all 8 buildings as buttons (preserving canonical village-building-* test ids) */}
        <div class="ds-village__dock" data-testid="village-dock" role="toolbar" aria-label="Gravenhold buildings">
          {STREET_ORDER.map((b) => {
            const meta = BUILDING_META[b];
            const alert = buildingAlert(s, b);
            const isHovered = hovered === b;
            return (
              <span
                key={b}
                style={{ display: 'contents' }}
                onPointerEnter={(e) => {
                  if (!isTouch(e)) setHover(b);
                }}
                onPointerLeave={(e) => {
                  if (!isTouch(e) && villageHovered.peek() === b) setHover(null);
                }}
              >
                <Button
                  testid={`village-building-${b}`}
                  size="small"
                  variant={b === 'gate' ? 'primary' : 'default'}
                  class={`ds-village__dock-btn ${isHovered ? 'ds-village__dock-btn--hovered' : ''}`}
                  title={`${meta.name} — ${meta.service}`}
                  onClick={() => openBuilding(b)}
                >
                  <span>{meta.shortName}</span>
                  {alert && <span class={`ds-village__dock-pip ${alert.kind !== 'danger' ? `ds-village__dock-pip--${alert.kind}` : ''}`} />}
                </Button>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
