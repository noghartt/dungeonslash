/**
 * Bundled OFL pixel / blackletter fonts (package.json @fontsource/*), latin subsets only. Which face to use where
 * and at which sizes it stays crisp is documented with the `--ds-font-*` variables in theme.css.
 */
import '@fontsource/jacquard-24/latin-400.css';
import '@fontsource/jacquard-12/latin-400.css';
import '@fontsource/jacquarda-bastarda-9/latin-400.css';
import '@fontsource/pixelify-sans/latin-400.css';
import '@fontsource/pixelify-sans/latin-700.css';
import '@fontsource/silkscreen/latin-400.css';
import '@fontsource/silkscreen/latin-700.css';
import '@fontsource/tiny5/latin-400.css';
import '@fontsource/vt323/latin-400.css';

export const FONT_FAMILIES = ['Jacquard 24', 'Jacquard 12', 'Jacquarda Bastarda 9', 'Pixelify Sans', 'Silkscreen', 'Tiny5', 'VT323'] as const;

/** Resolves when every bundled face is loaded (or failed), so the first screenshot has the real fonts. */
export async function loadFonts(doc: Document = document): Promise<void> {
  const fonts = doc.fonts;
  if (!fonts?.load) return;
  const sizes: Record<string, string> = { 'Jacquard 24': '24px', 'Jacquard 12': '12px', 'Jacquarda Bastarda 9': '18px', VT323: '16px', 'Pixelify Sans': '16px' };
  const wanted = FONT_FAMILIES.flatMap((family) => {
    const size = sizes[family] ?? '8px';
    const faces = [`${size} "${family}"`];
    if (family === 'Pixelify Sans' || family === 'Silkscreen') faces.push(`700 ${size} "${family}"`);
    return faces;
  });
  await Promise.all(wanted.map((font) => fonts.load(font).catch(() => [])));
  await fonts.ready;
}
