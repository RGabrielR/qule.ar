import { isInAppUserAgent } from "@mortero/shared/inAppBrowser";

/** El navegador interno de Instagram, X, TikTok, etc. No permite avisos y Google no deja entrar desde ahí. */
export const isInAppBrowser = () => isInAppUserAgent(navigator.userAgent);

export const isAndroid = () => /Android/.test(navigator.userAgent);
