import { useMe } from "../../App";

/** Si quien mira eligió tapar las fotos explícitas (Configuración → Fotos). */
export function useHideExplicit() {
  return useMe().me?.profile?.hideExplicit ?? false;
}

/**
 * ¿Tapar la foto de esta persona? Igual que en la grilla (blurFor en el API): solo si su foto principal está marcada
 * como explícita, quien mira eligió taparlas (Configuración → Fotos) y no es su propia foto. Para las fotitos del chat
 * general, los toques, las visitas, los mensajes y los grupos: el API manda la marca y cada quien la aplica según
 * su configuración, así sirve también para lo que llega en vivo a todo un grupo.
 */
export function useExplicitBlur() {
  const { me } = useMe();
  const hide = useHideExplicit();
  const myId = me?.user.id;
  return (person: { id: string; explicit?: boolean } | null | undefined) =>
    Boolean(person?.explicit && hide && person.id !== myId);
}
