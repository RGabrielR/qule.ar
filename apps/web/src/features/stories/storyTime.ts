import type { StoryPerson } from "../../api";

export function agoLabel(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

/** El renglón debajo del nombre: cuántas historias tiene y de cuándo es la última, o que se están revisando. */
export function storiesLabel({ stories }: StoryPerson) {
  const latest = stories.at(-1);
  if (!latest) return "Todavía no subiste ninguna";
  const count = `${stories.length} ${stories.length === 1 ? "historia" : "historias"}`;
  return `${count} · ${stories.some((story) => story.checking) ? "Revisando la foto" : agoLabel(latest.createdAt)}`;
}
