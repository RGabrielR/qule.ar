/** El navegador interno de Instagram, X, TikTok, etc. No permite avisos y Google no suele dejar entrar desde ahí. */
export const isInAppBrowser = () =>
  /Instagram|FBAN|FBAV|FB_IAB|Twitter|TwitterAndroid|BytedanceWebview|musical_ly|Line\/|GSA\//i.test(navigator.userAgent);
