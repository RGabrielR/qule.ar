const groupIdPattern = /^(?:general|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i;

function validGroupId(id: string | null | undefined) {
  return id && groupIdPattern.test(id) ? id : null;
}

export function groupIdFromPath(pathname: string) {
  return validGroupId(/^\/grupos\/([^/]+)\/?$/.exec(pathname)?.[1]);
}

export function groupIdFromSearch(search: string) {
  return validGroupId(new URLSearchParams(search).get("grupo"));
}

export function groupPath(id: string) {
  return `/grupos/${id}`;
}

/** El grupo de un link de esta app (`https://…/grupos/<id>`). Los de otro sitio no cuentan. */
export function groupIdFromUrl(url: URL) {
  if (url.origin !== window.location.origin) return null;
  return groupIdFromPath(url.pathname);
}

export function groupAuthPath(path: "/entrar" | "/bienvenida", id: string | null) {
  return id ? `${path}?${new URLSearchParams({ grupo: id })}` : path;
}
