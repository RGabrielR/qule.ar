/**
 * El usuario: el `@fede_ba` único de cada persona, que arma su link (`qule.ar/fede_ba`). Se elige una sola vez.
 * No es el nombre visible (`displayName`), que se repite y se cambia cuando quieras.
 */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;

/** Sin tildes, ñ ni puntos: así no hay dos que se vean iguales ni que parezcan un archivo del sitio. */
const FORMAT = new RegExp(`^[a-z0-9_]{${HANDLE_MIN},${HANDLE_MAX}}$`);

/**
 * Palabras que no puede usar nadie: las pantallas de la app (el link vive en la raíz), las que podrían serlo y las que
 * sirven para hacerse pasar por el equipo. Si agregás una pantalla en App.tsx, sumá acá la primera parte de su
 * dirección: una prueba del API (handles.test.ts) lo controla. Si alguien ya la tenía, su link con arroba
 * (`/@usuario`) sigue andando.
 */
const RESERVED = new Set([
  // Pantallas
  "entrar", "recuperar", "nueva_clave", "terminos", "privacidad", "bienvenida", "empezar", "cerca", "grupos", "mensajes",
  "perfil", "yo", "visitas", "favoritos", "toques", "admin",
  // Del servidor y del sitio
  "api", "assets", "files", "reacciones", "socket", "static", "www", "mail", "index", "manifest", "robots", "sitemap",
  // Posibles pantallas
  "ajustes", "app", "ayuda", "blog", "buscar", "configuracion", "contacto", "cuenta", "descargar", "eventos", "explorar",
  "gente", "grupo", "historias", "inicio", "invitacion", "login", "mapa", "mensaje", "notificaciones", "novedades",
  "para_ya", "perfiles", "registro", "reglas", "reportes", "salir", "seguridad", "sugerencias", "usuario", "usuarios",
  // El equipo y quien habla por la app
  "administracion", "administrador", "administradora", "equipo", "help", "mod", "oficial", "official", "qule", "root",
  "sistema", "staff", "support", "todos",
]);
/** Ni sueltas ni como parte de otro: `soporte_2`, `qule_ar_oficial`. Se miran sin guiones bajos. */
const RESERVED_PARTS = ["qulear", "soporte", "moderac", "moderador"];

/** Lo que se escribió o vino en un link, como se guarda: sin espacios ni arroba y en minúsculas. */
export const cleanHandle = (value: string) => value.trim().replace(/^@/, "").toLowerCase();

export function isReservedHandle(handle: string) {
  const plain = handle.replaceAll("_", "");
  return RESERVED.has(handle) || RESERVED_PARTS.some((part) => plain.includes(part));
}

/** Por qué no se puede elegir (ya pasado por cleanHandle), o null si está bien. No dice si está libre: eso lo sabe el API. */
export function handleProblem(handle: string): string | null {
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) return `Tiene que tener entre ${HANDLE_MIN} y ${HANDLE_MAX} caracteres.`;
  if (!FORMAT.test(handle)) return "Usá solo letras sin tilde, números y guion bajo.";
  if (!/[a-z]/.test(handle)) return "Tiene que llevar al menos una letra.";
  if (isReservedHandle(handle)) return HANDLE_TAKEN;
  return null;
}

/** Igual para uno en uso, uno reservado y uno de una cuenta borrada: no se cuenta cuál es el caso. */
export const HANDLE_TAKEN = "Ese usuario no está disponible. Probá con otro.";

/** Si puede ser el usuario de alguien (sin arroba). Lo que no puede serlo ni se busca. */
export const isHandle = (handle: string) => handleProblem(handle) === null;
