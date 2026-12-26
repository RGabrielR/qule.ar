import { useEffect, type Dispatch, type SetStateAction } from "react";
import { api, type StoriesFeed, type StoryPerson } from "../../api";

const EVERY_MS = 4_000;

/**
 * Mientras una historia propia está en revisión, pregunta cada tanto si ya salió, para sacarle el "Revisando" sin tener
 * que recargar. Solo toca las propias: el resto de la lista no se mueve mientras alguien la está mirando.
 */
export function useOwnStoryCheck(people: StoryPerson[], setPeople: Dispatch<SetStateAction<StoryPerson[]>>) {
  const checking = people.some((person) => person.mine && person.stories.some((story) => story.checking));
  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void api<StoriesFeed>("/stories", { signal: controller.signal }).then((data) => {
        const fresh = new Map(data.people.find((person) => person.mine)?.stories.map((story) => [story.id, story]));
        setPeople((current) => current.map((person) => person.mine
          ? { ...person, stories: person.stories.map((story) => fresh.get(story.id) ?? story) }
          : person));
      }).catch(() => undefined); // sin conexión: se vuelve a preguntar en la próxima vuelta
    }, EVERY_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [checking, setPeople]);
}
