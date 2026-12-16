import { BODY_TYPES, LOOKING_FOR, POSITIONS, RELATIONSHIP, TRIBES } from "@mortero/shared/peopleFilters";
import { ZODIAC_SIGNS } from "@mortero/shared/zodiac";

/**
 * Datos inventados para el entorno de prueba (ver seed.ts y docs/STAGING.md). Acá no se toca la base: solo se arma la
 * lista de personas, siempre la misma, así dos personas que prueban ven lo mismo y un error se puede repetir.
 *
 * Nada sale de producción. Los nombres son comunes y los mails terminan en .example, que no existe ni puede existir.
 */
export const PEOPLE = 100;
export const EMAIL_DOMAIN = "prueba.example";

/** Números al azar pero repetibles (mulberry32). */
export function random(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]) => list[int(0, list.length - 1)];
  const chance = (p: number) => next() < p;
  const some = <T>(list: readonly T[], max: number) => {
    const left = [...list];
    return Array.from({ length: int(0, Math.min(max, left.length)) }, () => left.splice(int(0, left.length - 1), 1)[0]);
  };
  return { next, int, pick, chance, some };
}

const NAMES = [
  "Tomás", "Nico", "Fede", "Lucho", "Martín", "Santi", "Javi", "Rodri", "Ema", "Pablo", "Gonza", "Seba", "Diego", "Maxi",
  "Juan", "Agus", "Facu", "Ale", "Leo", "Bruno", "Ramiro", "Iván", "Hernán", "Marcos", "Dante",
];
const ABOUT = [
  "Cine, birra y charla. Si pinta, vemos.", "Nuevo por acá. Me gusta caminar la ciudad de noche.",
  "Juego al vóley los martes. Busco gente para sumar al equipo.", "Cocino bien y lavo los platos. ¿Qué más querés?",
  "Discreto y tranqui. Primero charlemos.", "Fan de los recitales chicos y las pizzas grandes.",
  "Trabajo de noche, así que contesto tarde.", "Acá por amistades. De verdad.",
  "Osito con perro. El perro viene incluido.", "Estudio, laburo y duermo poco.",
  "Un texto largo para probar cómo se corta la descripción cuando alguien escribe mucho: me gusta leer, salir a correr a la mañana temprano, el mate amargo, las series malas, los domingos de lluvia, viajar en micro, los gatos ajenos y discutir durante horas cuál es la mejor heladería del barrio aunque siempre termine pidiendo lo mismo.",
];
const HIV = ["Negativo", "Negativo, con PrEP", "Positivo, indetectable", "Prefiero no decir"];

/** Más de la mitad en CABA, para probar la grilla llena; el resto, lejos, para los filtros de distancia. */
const PLACES = [
  { name: "CABA", lat: -34.6037, lng: -58.4116, spread: 0.05, weight: 60 },
  { name: "La Plata", lat: -34.9205, lng: -57.9536, spread: 0.03, weight: 10 },
  { name: "Rosario", lat: -32.9468, lng: -60.6393, spread: 0.03, weight: 10 },
  { name: "Córdoba", lat: -31.4167, lng: -64.1833, spread: 0.04, weight: 10 },
  { name: "Salta", lat: -24.7883, lng: -65.4106, spread: 0.02, weight: 5 },
  { name: "Mendoza", lat: -32.8895, lng: -68.8458, spread: 0.02, weight: 5 },
];

/** Cuentas con un papel fijo: las que conviene usar para probar. El número es el de su mail (cuenta001, cuenta002…). */
export const ROLES = {
  /** Administra el entorno y modera. Es la dueña de los grupos. */
  admin: 1,
  /** Modera, con permisos chicos. */
  moderator: 2,
  /** Para entrar y mirar: tiene chats, toques, favoritos y álbumes. */
  demo: 3,
  /** Suspendida, con un pedido de revisión abierto. */
  suspended: 4,
  /** Con reportes abiertos. */
  reported: 5,
  /** En incógnito: no tiene que aparecer en Gente. */
  incognito: 6,
  /** Sin foto, sin ubicación y sin ningún dato opcional. */
  empty: 7,
} as const;

export type Person = ReturnType<typeof people>[number];
export const personId = (n: number) => `prueba-${String(n).padStart(3, "0")}`;
export const emailOf = (n: number) => `cuenta${String(n).padStart(3, "0")}@${EMAIL_DOMAIN}`;

export function people(now: Date) {
  const r = random(2026);
  const places = PLACES.flatMap((p) => Array.from({ length: p.weight }, () => p));
  return Array.from({ length: PEOPLE }, (_, i) => {
    const n = i + 1;
    const empty = n === ROLES.empty;
    // Los primeros, siempre en CABA: así las cuentas con papel fijo se ven entre sí
    const place = n <= 10 ? PLACES[0] : r.pick(places);
    const age = n === 8 ? 18 : n === 9 ? 99 : r.int(19, 68);
    const createdDays = n <= 90 ? r.int(10, 300) : r.int(0, 2); // las últimas 10, recién llegadas (pestaña Nuevos)
    const seenMinutes = r.chance(0.4) ? r.int(0, 50) : r.int(60, 20 * 1440);
    const created = new Date(now.getTime() - createdDays * 86_400_000 - 3_600_000);
    const seen = new Date(Math.max(now.getTime() - seenMinutes * 60_000, created.getTime()));
    // El día siguiente al cumpleaños de ese año: la edad da justa sin importar qué día se corra
    const birthdate = new Date(Date.UTC(now.getUTCFullYear() - age, now.getUTCMonth(), now.getUTCDate() - 3)).toISOString().slice(0, 10);
    const optional = <T>(p: number, value: () => T) => {
      const v = r.chance(p);
      const made = value();
      return v && !empty ? made : null;
    };
    return {
      n,
      id: personId(n),
      email: emailOf(n),
      displayName: n === 10 ? "Maximiliano Alejandro de los Santos Paz" : `${NAMES[i % NAMES.length]} ${n}`,
      birthdate,
      showAge: r.chance(0.9),
      about: optional(0.75, () => r.pick(ABOUT)),
      heightCm: optional(0.8, () => r.int(155, 198)),
      weightKg: optional(0.7, () => r.int(52, 125)),
      // Sale en orden y no al azar: así hay gente en todos los roles, contexturas y tribus, y se prueban todos los filtros
      bodyType: empty ? null : BODY_TYPES[i % BODY_TYPES.length],
      position: empty ? null : POSITIONS[i % POSITIONS.length],
      tribes: empty ? [] : [...new Set([TRIBES[i % TRIBES.length], ...r.some(TRIBES, 2)])],
      lookingFor: empty ? [] : [...new Set([LOOKING_FOR[i % LOOKING_FOR.length], ...r.some(LOOKING_FOR, 2)])],
      relationship: empty ? null : RELATIONSHIP[i % RELATIONSHIP.length],
      pronouns: optional(0.4, () => r.pick(["él", "elle", "él/elle"])),
      zodiacSign: optional(0.5, () => r.pick(ZODIAC_SIGNS)),
      hasPlace: optional(0.7, () => r.pick(["si", "no"] as const)),
      hivStatus: optional(0.4, () => r.pick(HIV)),
      place: empty ? null : place,
      lat: place.lat + (r.next() - 0.5) * 2 * place.spread,
      lng: place.lng + (r.next() - 0.5) * 2 * place.spread,
      showDistance: r.chance(0.9),
      incognito: n === ROLES.incognito,
      // Una parte elige ver las fotos explícitas, para comparar las dos vistas
      hideExplicit: n % 4 !== 0,
      createdAt: created,
      lastSeenAt: n <= ROLES.demo ? now : seen,
    };
  });
}

/** Los grupos, además de General (que es de todo el mundo). Ids fijos: se pueden poner en GROUP_PHOTO_PILOT_IDS. */
export const GROUPS = [
  { id: "prueba-grupo-100", name: "Charla de todo el país", members: 100, messages: 120, tags: ["#charlar", "#amistad"], description: "Para probar un grupo grande y con mucho movimiento." },
  { id: "prueba-grupo-50", name: "Osos y amigos", members: 50, messages: 80, tags: ["#oso", "#chaser"], description: "Con fotos, encuestas y solicitudes para entrar." },
  { id: "prueba-grupo-10", name: "Vóley de los martes", members: 10, messages: 30, tags: ["#deportista"], description: "Un grupo chico." },
  { id: "prueba-grupo-2", name: "Club de lectura", members: 2, messages: 6, tags: [], description: "Recién empieza: son dos." },
] as const;
export const PHOTO_GROUP = "prueba-grupo-50";

export const CHAT = [
  "Buenas, ¿cómo va?", "¿Alguien para ir al cine el jueves?", "Jajaja tal cual", "Yo me sumo", "Hoy no llego, la próxima",
  "¿En qué barrio están?", "Bienvenido al grupo", "¿A qué hora es?", "Qué calor, por favor", "Llevo mate y facturas",
  "No conocía ese lugar, gracias por el dato", "¿Alguien vio la nueva temporada?", "Dale, quedamos así", "Uh, me lo perdí",
  "Un mensaje más largo para ver cómo se acomoda el globo cuando el texto ocupa varios renglones y la persona no para de escribir porque tiene mucho para contar.",
  "Ok", "¿Sigue en pie lo del sábado?", "Recién salgo del laburo", "Buen finde para todos", "Abrazo",
];
