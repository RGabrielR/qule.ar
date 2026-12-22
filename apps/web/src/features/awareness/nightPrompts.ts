import { useEffect, useState } from "react";

/**
 * Las consignas del grupo "Nadie brinda solo", para que siempre haya de qué hablar: una por momento en Nochebuena y
 * Navidad, y una por día del 26 al 30.
 * Cada una dura hasta que empieza la siguiente. Los horarios son de Argentina, estés donde estés, así todo el grupo
 * ve la misma. Para cambiar un texto o un horario alcanza con tocar esta lista, siempre ordenada por `startsAt`.
 */
export type NightPrompt = {
  /** Identifica la consigna: cerrar una no cierra las que siguen. */
  id: string;
  startsAt: string;
  title: string;
  question: string;
  hint: string;
};

export const NIGHT_PROMPTS: NightPrompt[] = [
  // El aviso y el ingreso directo abren cuando empieza el 24: que quien entra temprano también encuentre de qué hablar
  {
    id: "con-quien", startsAt: "2026-12-24T00:00:00-03:00", title: "Consigna del 24",
    question: "¿Con quién la pasás hoy?",
    hint: "Si la pasás por tu cuenta, acá hay compañía.",
  },
  {
    id: "cocina", startsAt: "2026-12-24T12:00:00-03:00", title: "Consigna del mediodía",
    question: "¿Qué se cocina para esta noche?",
    hint: "Si vas a pedir algo o comer un pancho, también cuenta.",
  },
  {
    id: "look", startsAt: "2026-12-24T17:00:00-03:00", title: "Consigna de las 17 h",
    question: "¿Qué te ponés esta noche?",
    hint: "El pijama también es un look.",
  },
  {
    id: "desde-donde", startsAt: "2026-12-24T20:00:00-03:00", title: "Consigna de las 20 h",
    question: "¿Desde dónde escribís?",
    hint: "Contá tu barrio, tu ciudad o tu provincia. La dirección, mejor no.",
  },
  {
    id: "mesa", startsAt: "2026-12-24T21:00:00-03:00", title: "Consigna de las 21 h",
    question: "¿Vitel toné o ensalada rusa?",
    hint: "También vale contar qué hay en tu mesa, aunque sea un sánguche.",
  },
  {
    id: "cancion", startsAt: "2026-12-24T22:00:00-03:00", title: "Consigna de las 22 h",
    question: "¿Qué canción ponés esta noche?",
    hint: "Decí el tema y quién lo canta, y armamos la lista en el chat.",
  },
  {
    id: "frase", startsAt: "2026-12-24T23:00:00-03:00", title: "Consigna de las 23 h",
    question: "¿Qué te hubiera gustado escuchar en tu mesa?",
    hint: "Dejalo acá: capaz alguien más también lo necesita.",
  },
  {
    id: "brindis", startsAt: "2026-12-25T00:00:00-03:00", title: "Consigna de las 12",
    question: "¡Feliz Navidad! ¿Por qué brindás?",
    hint: "Con sidra, mate o agua: lo que tengas a mano.",
  },
  {
    id: "algo-lindo", startsAt: "2026-12-25T01:00:00-03:00", title: "Consigna de la 1",
    question: "Respondele algo lindo a alguien que no conozcas",
    hint: "Elegí un mensaje del grupo y contestale.",
  },
  {
    id: "sobras", startsAt: "2026-12-25T12:00:00-03:00", title: "Consigna del mediodía",
    question: "¿Qué sobró de anoche?",
    hint: "Y cómo la pasaste, si tenés ganas de contar.",
  },
  // Entre Navidad y Año Nuevo, una por día
  {
    id: "finde", startsAt: "2026-12-26T00:00:00-03:00", title: "Consigna del día",
    question: "¿Qué plan tenés para el finde?",
    hint: "Si el plan es no hacer nada, también cuenta.",
  },
  {
    id: "domingo", startsAt: "2026-12-27T00:00:00-03:00", title: "Consigna del día",
    question: "¿Qué peli o serie recomendás para un domingo?",
    hint: "Una sola: la que le dirías a cualquiera.",
  },
  {
    id: "inocentes", startsAt: "2026-12-28T00:00:00-03:00", title: "Consigna del día",
    question: "¿Cuál es la mejor broma que te hicieron?",
    hint: "Hoy es el Día de los Inocentes: contala acá.",
  },
  {
    id: "lo-mejor", startsAt: "2026-12-29T00:00:00-03:00", title: "Consigna del día",
    question: "¿Qué fue lo mejor que te pasó este año?",
    hint: "Puede ser algo chiquito.",
  },
  {
    id: "el-31", startsAt: "2026-12-30T00:00:00-03:00", title: "Consigna del día",
    question: "¿Cómo vas a pasar el 31?",
    hint: "Si todavía no tenés plan, contalo: capaz alguien está igual.",
  },
];

/** Hasta cuándo se ve la última: cuando termina el 30. */
export const NIGHT_PROMPTS_END = "2026-12-31T00:00:00-03:00";

/** La consigna de este momento (o null) y cuándo cambia (null si ya no queda ninguna). */
export function nightPromptAt(now: number): { prompt: NightPrompt | null; changesAt: number | null } {
  const end = Date.parse(NIGHT_PROMPTS_END);
  if (now >= end) return { prompt: null, changesAt: null };
  const next = NIGHT_PROMPTS.findIndex((p) => Date.parse(p.startsAt) > now);
  if (next === -1) return { prompt: NIGHT_PROMPTS[NIGHT_PROMPTS.length - 1], changesAt: end };
  return { prompt: NIGHT_PROMPTS[next - 1] ?? null, changesAt: Date.parse(NIGHT_PROMPTS[next].startsAt) };
}

/** setTimeout no soporta esperas más largas que esto (unos 24 días): se vuelve a calcular al llegar. */
const MAX_WAIT_MS = 2 ** 31 - 1;

/** La consigna de ahora. Cambia sola a la hora justa, y al volver a la app si el celu estaba bloqueado. */
export function useNightPrompt(): NightPrompt | null {
  const [prompt, setPrompt] = useState(() => nightPromptAt(Date.now()).prompt);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      const now = Date.now();
      const { prompt: current, changesAt } = nightPromptAt(now);
      setPrompt(current);
      if (changesAt !== null) timer = setTimeout(update, Math.min(changesAt - now, MAX_WAIT_MS));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return prompt;
}
