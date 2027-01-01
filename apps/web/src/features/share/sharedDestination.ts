import { cleanHandle, isHandle } from "@mortero/shared/handle";
import { groupIdFromPath, groupIdFromSearch, groupPath } from "../groups/groupLink";

/**
 * A dónde llevaba el link compartido (un grupo o un perfil) con el que alguien llegó sin haber entrado.
 * Viaja en la dirección de Entrar y de Bienvenida, y solo como id o usuario: así nunca lleva a otra pantalla ni a otro sitio.
 */
const profileIdPattern = /^[\w-]{1,64}$/;

function validProfileId(id: string | null | undefined) {
  return id && profileIdPattern.test(id) ? id : null;
}

/** El usuario tal como se guarda, o null si no puede ser el de nadie (por ejemplo, si es una pantalla de la app). */
function validHandle(value: string | null | undefined) {
  const handle = cleanHandle(value ?? "");
  return isHandle(handle) ? handle : null;
}

/** El link a un perfil: con su usuario si eligió uno (`/fede_ba`), o con el id. */
export function profilePath(id: string, handle?: string | null) {
  return handle ? `/${handle}` : `/perfil/${id}`;
}

export function destinationFromPath(pathname: string) {
  const groupId = groupIdFromPath(pathname);
  if (groupId) return groupPath(groupId);
  const profileId = validProfileId(/^\/perfil\/([^/]+)\/?$/.exec(pathname)?.[1]);
  if (profileId) return profilePath(profileId);
  const handle = validHandle(/^\/(@?\w+)\/?$/.exec(pathname)?.[1]);
  return handle && `/${handle}`;
}

export function destinationFromSearch(search: string) {
  const groupId = groupIdFromSearch(search);
  if (groupId) return groupPath(groupId);
  const params = new URLSearchParams(search);
  const profileId = validProfileId(params.get("perfil"));
  if (profileId) return profilePath(profileId);
  const handle = validHandle(params.get("usuario"));
  return handle && `/${handle}`;
}

/** Entrar o Bienvenida, con el destino para volver después: `/entrar?grupo=<id>`, `?perfil=<id>` o `?usuario=<usuario>`. */
export function authPath(path: "/entrar" | "/bienvenida", destination: string | null) {
  if (!destination) return path;
  const [, section, id] = destination.split("/");
  const param = id ? { [section === "grupos" ? "grupo" : "perfil"]: id } : { usuario: section };
  return `${path}?${new URLSearchParams(param)}`;
}
