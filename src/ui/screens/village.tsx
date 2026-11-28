/**
 * Gravenhold hub screen (GDD §10): night village canvas scene with 8 clickable building silhouettes,
 * floating nameplate on hover, hero summary panel, navigation bar, notice strip, accessible building dock
 * and keyboard shortcuts (C, T, Esc).
 */
import { useEffect, useRef } from 'preact/hooks';
import { game, navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state as stateSignal } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { clamp } from '../../core/math';
import { VIEW_H, VIEW_W } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import { getVillageArt } from '../../render/scenes/village';
import { Button } from '../base';
import { BUILDING_META, HeroSummary, STREET_ORDER, buildingAlert, buildVillageNotices, openBuilding, registerVillageScene, villageHovered } from '../village';
import '../village/village.css';

// Register the Gravenhold canvas scene as soon as this screen module loads (before boot's pickScene runs).
registerVillageScene();

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function VillageScreen(_props: ScreenProps) {
  const s = stateSignal.value;
  const h = s.hero;
  const hovered = villageHovered.value;
  const art = getVillageArt();
  const hotspotLayerRef = useRef<HTMLDivElement>(null);

  const setHover = (next: BuildingId | null): void => {
    if (villageHovered.peek() === next) return;
    villageHovered.value = next;
    if (next) uiSound('hover');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('.ds-modal')) return;
      const key = event.key;
      if (key === 'c' || key === 'C') {
        event.preventDefault();
        uiSound('open');
        navigate('character');
      } else if (key === 't' || key === 'T') {
        event.preventDefault();
        uiSound('open');
        navigate('tree');
      } else if (key === 'Escape') {
        event.preventDefault();
        uiSound('open');
        navigate('settings');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      villageHovered.value = null;
    };
  }, []);

  const toViewPoint = (event: PointerEvent): { x: number; y: number } | null => {
    const layer = hotspotLayerRef.current;
    if (!layer) return null;
    const rect = layer.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * VIEW_W,
      y: ((event.clientY - rect.top) / rect.height) * VIEW_H,
    };
  };

  const notices = buildVillageNotices(s);
  const hoveredMeta = hovered ? BUILDING_META[hovered] : null;
  const hoveredRect = hovered ? art.rects[hovered] : null;
  const hoveredAlert = hovered ? buildingAlert(s, hovered) : null;

  return (
    <div class="ds-screen ds-village" data-testid="village-screen">
      {/* Interactive canvas building hotspots */}
      <div
        ref={hotspotLayerRef}
        class="ds-village__hotspots"
        data-testid="village-hotspots"
        onPointerMove={(event) => {
          const pt = toViewPoint(event);
          if (!pt) return;
          setHover(art.hit(pt.x, pt.y));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {STREET_ORDER.map((b) => {
          const rect = art.rects[b];
          const meta = BUILDING_META[b];
          const alert = buildingAlert(s, b);
          return (
            <button
              key={b}
              type="button"
              class="ds-village__hotspot"
              data-testid={`village-hotspot-${b}`}
              aria-label={`${meta.name}: ${meta.service}`}
              style={{
                left: `${rect.x}px`,
                top: `${rect.y}px`,
                width: `${rect.w}px`,
                height: `${rect.h}px`,
              }}
              onPointerEnter={() => setHover(b)}
              onFocus={() => setHover(b)}
              onBlur={() => {
                if (villageHovered.peek() === b) setHover(null);
              }}
              onClick={() => {
                uiSound('click');
                openBuilding(b);
              }}
            >
              {alert && (
                <span
                  class={`ds-village__building-pip ${alert.kind !== 'danger' ? `ds-village__building-pip--${alert.kind}` : ''}`}
                  data-testid={`village-hotspot-alert-${b}`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Floating building nameplate anchored consistently above the hovered / focused building */}
      {hoveredMeta && hoveredRect && (() => {
        const plateW = 176;
        const centerX = hoveredRect.x + Math.floor(hoveredRect.w / 2);
        const plateLeft = clamp(centerX - Math.floor(plateW / 2), 6, VIEW_W - plateW - 6);
        const plateTop = clamp(hoveredRect.y - 6, 80, 232);
        const caretX = clamp(centerX - plateLeft, 10, plateW - 10);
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
              <div class="ds-label ds-village__plate-hint">{hoveredMeta.actionHint}</div>
              <span class="ds-village__plate-caret" style={{ left: `${caretX}px` }} aria-hidden="true" />
            </div>
            <div
              class="ds-village__ground-label"
              data-testid="village-ground-label"
              style={{
                left: `${clamp(centerX, 46, VIEW_W - 46)}px`,
                top: `${hoveredRect.y + hoveredRect.h + 4}px`,
              }}
            >
              {hoveredMeta.name}
            </div>
          </>
        );
      })()}

      {/* HUD overlay */}
      <div class="ds-village__hud">
        {h && <HeroSummary hero={h} village={s.village} />}

        <nav class="ds-village__nav" data-testid="nav">
          <Button testid="nav-character" size="small" title="Character sheet, gear, body & tactics (C)" onClick={() => navigate('character')}>
            Hero [C]
          </Button>
          <Button testid="nav-tree" size="small" title="Passive skill tree (T)" onClick={() => navigate('tree')}>
            <span>Tree [T]</span>
            {h && h.skillPoints > 0 && (
              <span class="ds-village__badge" data-testid="village-tree-badge">
                +{h.skillPoints}
              </span>
            )}
          </Button>
          <Button testid="nav-settings" size="small" title="Audio, gore & combat settings (Esc)" onClick={() => navigate('settings')}>
            Settings
          </Button>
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
                onPointerEnter={() => setHover(b)}
                onPointerLeave={() => {
                  if (villageHovered.peek() === b) setHover(null);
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
