import { appTitle } from "./brand";

/** Lo completa vite.config.ts según la dirección con la que se compila (APP_URL). */
declare const __STAGING__: boolean;

/** Si esta es la app de prueba (staging) y no la de verdad. */
export const IS_STAGING = __STAGING__;
/** El nombre en la pestaña del navegador. */
export const APP_TITLE = appTitle(IS_STAGING);
