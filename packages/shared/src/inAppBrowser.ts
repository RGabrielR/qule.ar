/**
 * El navegador interno de otra app (Instagram, Facebook, X, TikTok, Line o un WebView de Android).
 * Google no deja entrar desde ahí, y tampoco hay avisos. Lo usan la pantalla de entrada y el registro de Google del
 * servidor, para que los dos cuenten lo mismo.
 */
export const IN_APP_BROWSER = /Instagram|FBAN|FBAV|FB_IAB|Twitter|BytedanceWebview|musical_ly|Line\/|GSA\/|; wv\)/i;

export const isInAppUserAgent = (userAgent: string) => IN_APP_BROWSER.test(userAgent);

/**
 * En Android, un link que abre la misma dirección en Chrome. Si Chrome no está, el navegador sigue en la dirección
 * común (browser_fallback_url).
 */
export function chromeIntentUrl(href: string) {
  const url = new URL(href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
}
