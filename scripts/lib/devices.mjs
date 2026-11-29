// Phone and tablet presets for the browser tools (smoke `--device <name>`, e2e `export const device = …`), and the
// one way to put a puppeteer page into such a device: viewport + device pixel ratio + touch emulation (so the page
// sees `(pointer: coarse)`, `navigator.maxTouchPoints` and real touch events) + a mobile user agent + the safe-area
// insets of the notch / home indicator (`env(safe-area-inset-*)`, through CDP).
//
// Capabilities the shell asks about are part of a device too: `fullscreen: false` takes the Fullscreen API away (an
// iPhone has none — the iPhone presets say so), `standalone: true` makes the page a home-screen app
// (`navigator.standalone`, `(display-mode: standalone)`).
//
// Sizes are CSS px of the whole screen, i.e. the game as a home-screen app or in fullscreen; a browser tab with its
// toolbars is smaller (give a scenario its own `{ width, height, … }` object for that).

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

/** @typedef {{width: number, height: number, deviceScaleFactor: number, isMobile?: boolean, hasTouch?: boolean, isLandscape?: boolean, userAgent?: string, safeArea?: {top?: number, right?: number, bottom?: number, left?: number}, fullscreen?: boolean, standalone?: boolean}} Device */

/** @type {Record<string, Device>} */
export const DEVICES = {
  // iPhone 14 / 15 (390×844 @3): the notch on the short sides, the home indicator below. No Fullscreen API on iPhones.
  'iphone-landscape': { width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true, userAgent: IOS, fullscreen: false, safeArea: { top: 0, right: 47, bottom: 21, left: 47 } },
  'iphone-portrait': { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: false, userAgent: IOS, fullscreen: false, safeArea: { top: 47, right: 0, bottom: 34, left: 0 } },
  // iPhone 15 Pro Max (430×932 @3)
  'iphone-max-landscape': { width: 932, height: 430, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true, userAgent: IOS, fullscreen: false, safeArea: { top: 0, right: 59, bottom: 21, left: 59 } },
  'iphone-max-portrait': { width: 430, height: 932, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: false, userAgent: IOS, fullscreen: false, safeArea: { top: 59, right: 0, bottom: 34, left: 0 } },
  // iPhone SE / 8 (375×667 @2): no notch
  'iphone-se-landscape': { width: 667, height: 375, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true, userAgent: IOS, fullscreen: false },
  'iphone-se-portrait': { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: false, userAgent: IOS, fullscreen: false },
  // a 1080×2400 Android phone (Pixel 7/8 class, 412×915 @2.625)
  'android-landscape': { width: 915, height: 412, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, isLandscape: true, userAgent: ANDROID },
  'android-portrait': { width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, isLandscape: false, userAgent: ANDROID },
  // a 1440×2960 Android phone (Galaxy S8/S9 class, 360×740 @4): 740×360 is an exact 16:9-and-a-bit
  'android-dense-landscape': { width: 740, height: 360, deviceScaleFactor: 4, isMobile: true, hasTouch: true, isLandscape: true, userAgent: ANDROID },
  'android-dense-portrait': { width: 360, height: 740, deviceScaleFactor: 4, isMobile: true, hasTouch: true, isLandscape: false, userAgent: ANDROID },
  // iPad Air (820×1180 @2) and the classic 768×1024 @2
  'ipad-landscape': { width: 1180, height: 820, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true, userAgent: IPAD },
  'ipad-portrait': { width: 820, height: 1180, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: false, userAgent: IPAD },
  'ipad-classic-landscape': { width: 1024, height: 768, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true, userAgent: IPAD },
  'ipad-classic-portrait': { width: 768, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: false, userAgent: IPAD },
};

/** A device from a preset name or an object (`{ width, height, deviceScaleFactor, … }`); throws on an unknown name. */
export function resolveDevice(device) {
  if (device == null) return null;
  if (typeof device === 'string') {
    const preset = DEVICES[device];
    if (!preset) throw new Error(`unknown device "${device}" (presets: ${Object.keys(DEVICES).join(', ')})`);
    return { name: device, ...preset };
  }
  if (!(device.width > 0 && device.height > 0)) throw new Error('a device needs a width and a height');
  return { deviceScaleFactor: 1, isMobile: true, hasTouch: true, isLandscape: device.width > device.height, ...device };
}

const sessions = new WeakMap();
const capScripts = new WeakMap();

/** Runs in the page: what a device cannot do (no Fullscreen API) or is (a home-screen app). */
function stubCapabilities(caps) {
  if (!caps.fullscreen) {
    // as on an iPhone: the document says no, and the methods do not exist
    for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(Document.prototype, key, { configurable: true, get: () => false });
    for (const key of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) {
      try { delete Element.prototype[key]; } catch { /* not there */ }
      try { delete HTMLElement.prototype[key]; } catch { /* not there */ }
    }
  }
  if (caps.standalone) Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
}

/**
 * Put `page` into the device (before navigating): viewport, pixel ratio, touch emulation, user agent, safe area.
 * A device without `hasTouch` keeps the mouse; with it, `page.touchscreen` / the driver's `tap`, `longPress` and
 * `touchDrag` send real touches (pointer events with `pointerType: 'touch'`), and mouse helpers (`click`, `drag`)
 * still send mouse events.
 */
export async function applyDevice(page, device) {
  const d = resolveDevice(device);
  if (!d) return null;
  const hasTouch = d.hasTouch !== false;
  await page.setViewport({ width: d.width, height: d.height, deviceScaleFactor: d.deviceScaleFactor ?? 1, isMobile: d.isMobile !== false, hasTouch, isLandscape: d.isLandscape ?? d.width > d.height });
  const ua = d.userAgent ?? (d.isMobile !== false ? ANDROID : undefined);
  if (ua) await page.setUserAgent(ua);
  // emulation set through a CDP session lasts as long as the session: one per page, kept for the page's life
  let cdp = sessions.get(page);
  if (!cdp) {
    cdp = await page.createCDPSession();
    sessions.set(page, cdp);
  }
  if (hasTouch) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const s = d.safeArea ?? {};
  // experimental CDP: an older Chrome without it leaves the insets at 0 (the layout then just has no notch)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: s.top ?? 0, right: s.right ?? 0, bottom: s.bottom ?? 0, left: s.left ?? 0 } }).catch(() => {});
  // capabilities: stubbed in every NEW document of the page, and in the current one as far as that is possible
  // (taking a capability away works at once; a device that has it back needs a navigation)
  const caps = { fullscreen: d.fullscreen !== false, standalone: d.standalone === true };
  const previous = capScripts.get(page);
  if (previous) await page.removeScriptToEvaluateOnNewDocument(previous).catch(() => {});
  capScripts.delete(page);
  if (!caps.fullscreen || caps.standalone) {
    const { identifier } = await page.evaluateOnNewDocument(stubCapabilities, caps);
    capScripts.set(page, identifier);
    await page.evaluate(stubCapabilities, caps).catch(() => {});
  }
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: caps.standalone ? 'standalone' : '' }] }).catch(() => {});
  return d;
}

/** Resize / turn an emulated device in place (keeps touch and the user agent): `await setDeviceViewport(page, 'iphone-portrait')`. */
export async function setDeviceViewport(page, device) {
  return applyDevice(page, device);
}

/**
 * A screenshot clip for an emulated device that an image reader can open: the whole viewport at the largest of
 * (device pixels, 2×, 1.5×, 1× CSS px) that stays within `maxSide` px (an iPhone at @3 is 2532 px wide).
 * `page.screenshot({ clip })`. Null for no device (the default screenshot is fine).
 */
export function readableClip(device, maxSide = 2000) {
  if (!device) return null;
  const dpr = device.deviceScaleFactor ?? 1;
  const long = Math.max(device.width, device.height);
  const out = [dpr, 2, 1.5, 1].find((k) => k <= dpr && long * k <= maxSide) ?? Math.min(1, maxSide / long);
  return { x: 0, y: 0, width: device.width, height: device.height, scale: out / dpr };
}
