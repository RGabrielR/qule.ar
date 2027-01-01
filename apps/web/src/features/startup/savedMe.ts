import type { Me } from "../../api";

/**
 * Lo mínimo de tu cuenta, guardado en este dispositivo: al abrir la app, las pantallas principales se dibujan sin
 * esperar a que el servidor conteste quién sos. Se confirma por detrás.
 *
 * No da acceso a nada: cada pedido lo sigue decidiendo el servidor con la sesión. Nunca se guardan el mail, el nombre,
 * la fecha de nacimiento, la ubicación, datos de salud, fotos ni si moderás. Se borra al cerrar sesión, o si la cuenta
 * ya no puede entrar.
 */
const KEY = "mortero:cuenta";
const MAX_AGE_MS = 7 * 24 * 3_600_000;

type Profile = NonNullable<Me["profile"]>;
type SavedMe = { at: number; id: string; groupNotices: boolean }
  & Pick<Profile, "hasLocation" | "showDistance" | "incognito" | "hideExplicit" | "termsVersion">;

export function forgetSavedMe() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nada guardado
  }
}

/** Solo de una cuenta que puede usar la app: sin perfil, sin confirmar o suspendida, se espera al servidor. */
export function saveMe({ user, profile }: Me) {
  if (!profile || !user.listed || profile.suspendedAt) return forgetSavedMe();
  const saved: SavedMe = {
    at: Date.now(),
    id: user.id,
    groupNotices: profile.notifyPrefs?.grupos !== false,
    hasLocation: profile.hasLocation,
    showDistance: profile.showDistance,
    incognito: profile.incognito,
    hideExplicit: profile.hideExplicit,
    termsVersion: profile.termsVersion,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    forgetSavedMe();
  }
}

/** Una cuenta provisoria, con lo que no se guarda en blanco. Solo sirve para las pantallas de `opensWithSavedMe`. */
export function loadSavedMe(): Me | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedMe | null;
    if (!saved) return null;
    const age = Date.now() - saved.at;
    if (typeof saved.id !== "string" || !(age >= 0 && age < MAX_AGE_MS)) {
      forgetSavedMe();
      return null;
    }
    return {
      // El mail figura confirmado para que el cartel que lo muestra espere a tenerlo
      user: { id: saved.id, email: "", name: "", isAdmin: false, access: [], emailVerified: true, listed: true },
      profile: {
        displayName: "", birthdate: "", age: 0, about: null, heightCm: null, weightKg: null, bodyType: null, position: null,
        tribes: [], lookingFor: [], relationship: null, pronouns: null, zodiacSign: null, kinks: [], hasPlace: null, hivStatus: null,
        lastTested: null, showAge: true, groupInvites: true, showGroups: false, suspendedAt: null, suspendedUntil: null, suspendReason: null,
        notifyPrefs: saved.groupNotices ? {} : { grupos: false },
        hasLocation: saved.hasLocation, showDistance: saved.showDistance, incognito: saved.incognito,
        hideExplicit: saved.hideExplicit, termsVersion: saved.termsVersion,
      },
      photos: [],
      albums: [],
    };
  } catch {
    return null;
  }
}

/**
 * Las pantallas que se pueden dibujar con la cuenta provisoria: listas, que no muestran ni editan tus datos, y los
 * textos legales. Las demás esperan al servidor: Editar perfil, por ejemplo, arrancaría en blanco y podría guardarse así.
 */
const READY = new Set(["/", "/cerca", "/mensajes", "/grupos", "/terminos", "/privacidad"]);
export const opensWithSavedMe = (pathname: string) => READY.has(pathname);
