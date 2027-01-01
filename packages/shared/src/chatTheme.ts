/**
 * El tema de un chat: un color y lo que cae de fondo. En un chat privado lo elige cada persona y queda en su
 * dispositivo; en un grupo lo eligen quienes lo administran y lo ven todos. Sin tema (null) es el de siempre.
 * Los colores están en packages/brand (chatColors); lo que cae son reacciones, o estrellitas.
 */
export type ChatTheme = { color: string; falling: string[] };

/** Las estrellitas de Año Nuevo: lo único que cae sin ser una reacción. */
export const FALLING_STARS = "estrellitas";
/** Cuántas cosas distintas pueden caer a la vez. */
export const MAX_FALLING = 5;
