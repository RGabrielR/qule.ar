import { groupIdFromPath, groupIdFromSearch, groupPath } from "../groups/groupLink";

/**
 * A dónde llevaba el link compartido (un grupo o un perfil) con el que alguien llegó sin haber entrado.
 * Viaja en la dirección de Entrar y de Bienvenida, y solo como id: así nunca lleva a otra pantalla ni a otro sitio.
 */
const profileIdPattern = /^[\w-]{1,64}$/;

function validProfileId(id: string | null | undefined) {
  return id && profileIdPattern.test(id) ? id : null;
}

export function profilePath(id: string) {
  return `/perfil/${id}`;
}

export function destinationFromPath(pathname: string) {
  const groupId = groupIdFromPath(pathname);
  if (groupId) return groupPath(groupId);
  const profileId = validProfileId(/^\/perfil\/([^/]+)\/?$/.exec(pathname)?.[1]);
  return profileId ? profilePath(profileId) : null;
}

export function destinationFromSearch(search: string) {
  const groupId = groupIdFromSearch(search);
  if (groupId) return groupPath(groupId);
  const profileId = validProfileId(new URLSearchParams(search).get("perfil"));
  return profileId ? profilePath(profileId) : null;
}

/** Entrar o Bienvenida, con el destino para volver después: `/entrar?grupo=<id>` o `/entrar?perfil=<id>`. */
export function authPath(path: "/entrar" | "/bienvenida", destination: string | null) {
  if (!destination) return path;
  const [, section, id] = destination.split("/");
  return `${path}?${new URLSearchParams({ [section === "grupos" ? "grupo" : "perfil"]: id })}`;
}
