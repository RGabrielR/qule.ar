import type { SpamRules } from "../../api";

/** "2 mensajes cada 2 min": cuántos mensajes se pueden mandar seguidos y en cuánto tiempo. */
export function slowModeRate({ burst, intervalSeconds }: SpamRules) {
  const windowSecs = burst * intervalSeconds;
  const interval = windowSecs < 60 ? `${windowSecs} s` : `${Math.round((windowSecs / 60) * 10) / 10} min`;
  return `${burst} ${burst === 1 ? "mensaje" : "mensajes"} cada ${interval}`;
}

export const slowModeText = (rules: SpamRules) => `Modo lento · ${slowModeRate(rules)}`;
