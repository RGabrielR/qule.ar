import { useEffect, type Dispatch, type SetStateAction } from "react";
import { api, type Story, type StoryPerson } from "../../api";

/** La revisión suele tardar unos segundos. Si tarda más (el modelo puede estar caído), se pregunta cada vez menos. */
const FIRST_WAIT_MS = 4_000;
const MAX_WAIT_MS = 60_000;
const SLOWER = 1.5;

/**
 * Mientras una historia propia está en revisión, pregunta cada tanto si ya salió, para sacarle el "Revisando" sin tener
 * que recargar. Pide solo las propias: el resto de la lista no se mueve mientras alguien la está mirando.
 */
export function useOwnStoryCheck(people: StoryPerson[], setPeople: Dispatch<SetStateAction<StoryPerson[]>>) {
  const checking = people.some((person) => person.mine && person.stories.some((story) => story.checking));
  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    let wait = FIRST_WAIT_MS;
    let timer = window.setTimeout(ask, wait);
    async function ask() {
      if (!document.hidden) {
        wait = Math.min(wait * SLOWER, MAX_WAIT_MS);
        try {
          const { stories } = await api<{ stories: Story[] }>("/stories/mine", { signal: controller.signal });
          const fresh = new Map(stories.map((story) => [story.id, story]));
          // Las reacciones no vienen: quedan las que ya estaban
          setPeople((current) => current.map((person) => person.mine
            ? { ...person, stories: person.stories.map((story) => ({ ...(fresh.get(story.id) ?? story), reactions: story.reactions })) }
            : person));
        } catch {
          // Sin conexión: se vuelve a preguntar en la próxima vuelta
        }
      }
      // Recién ahora se cuenta la espera: si el servidor está lento, los pedidos no se juntan
      if (!controller.signal.aborted) timer = window.setTimeout(ask, wait);
    }
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [checking, setPeople]);
}
