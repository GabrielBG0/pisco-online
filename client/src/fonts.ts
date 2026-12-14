import type { Lang } from './i18n';

let jaLoaded = false;

/**
 * Japanese fonts load only when Japanese is picked. The chunked CSS splits the glyphs by unicode range,
 * so the browser fetches just the pieces a screen uses. Self hosted, as the content security policy wants.
 */
export function loadFonts(lang: Lang) {
  if (lang !== 'ja' || jaLoaded) return;
  jaLoaded = true;
  void Promise.all([
    import('@fontsource/noto-sans-jp/500.css'),
    import('@fontsource/noto-sans-jp/700.css'),
    import('@fontsource/noto-sans-jp/800.css'),
    import('@fontsource/noto-serif-jp/900.css'),
  ]);
}
