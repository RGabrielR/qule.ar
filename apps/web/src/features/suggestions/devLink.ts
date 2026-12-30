// Los links a la sección para devs van en la descripción de los PRs o los da la terminal: si hace falta entrar primero, después se vuelve ahí.
const devPath = /^\/devs(?:\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|\/autorizar\/[\da-f]{64})?\/?$/i;

export const isDevPath = (pathname: string) => devPath.test(pathname);

export const devAuthPath = (pathname: string) => `/entrar?${new URLSearchParams({ volver: pathname })}`;

/** Solo acepta esta sección: la dirección la puede armar cualquiera. */
export function devPathFromSearch(search: string) {
  const path = new URLSearchParams(search).get("volver");
  return path && isDevPath(path) ? path : null;
}
