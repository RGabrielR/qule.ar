/**
 * Respuestas sugeridas para el chat entre dos personas. Son frases fijas y reglas: no hay ningún modelo, no se manda
 * nada a ningún lado y la sugerencia nunca copia texto del mensaje que llegó.
 *
 * La regla de oro: solo se sugiere si se entendió TODO lo que escribió la otra persona. Cada palabra tiene que ser
 * parte de una frase de RULES (o de FILLERS). Si queda una sola palabra afuera, no se sugiere nada. Así, lo que pide un
 * dato (edad, zona, fotos), propone verse o habla de sexo se queda sin sugerencias sin tener que listarlo.
 *
 * Para sumar una frase: agregala en `phrases` (se comparan sin tildes, signos ni letras repetidas) y sumá un caso en
 * apps/api/src/reply-suggestions.test.ts. Las respuestas no pueden dar datos, aceptar encuentros ni ser sexuales.
 */

/** Un mensaje de la charla. `text` es null si no es solo texto (foto, álbum, foto temporal). */
export type ChatLine = { mine: boolean; text: string | null; at: number };

export const MAX_SUGGESTIONS = 3;
/** Con una sola opción la fila no ayuda a elegir. */
const MIN_SUGGESTIONS = 2;
/** Más que esto seguido ya es una charla, no un saludo. */
const MAX_LINES = 4;
const MAX_CHARS = 200;
/** Un "que descanses" o un "buen día" de ayer ya no se contesta igual. */
const FRESH_MS = 4 * 3_600_000;

type Rule = {
  phrases: string[];
  replies: string[];
  /** Saludo: si además preguntan algo, se contesta la pregunta. */
  greeting?: boolean;
  /** Despedida: le gana a todo lo demás y vence (FRESH_MS). */
  closing?: boolean;
};

const HELLO = ["Hola, ¿cómo va?", "Hola, ¿qué tal?", "Buenas, ¿todo bien?"];
const GOOD_NIGHT = ["Buenas noches, que descanses", "Que descanses", "Hasta mañana, que duermas bien"];
/** Ya se saludaron: lo que sigue es preguntar cómo anda. */
const AFTER_HELLO = ["¿Cómo va?", "¿Todo bien?", "¿En qué andás?"];
const GLAD = ["Me alegro", "¡Qué bueno!", "Me alegro, ¿qué contás?"];
const FINE_TOO = ["Todo bien también", "Bien, por suerte", "Acá ando, tranqui"];

const RULES = {
  hola: { greeting: true, replies: HELLO, phrases: ["hola", "holis", "buenas", "hey", "hi", "hello", "hola hola", "muy buenas", "aloha"] },
  buenDia: { greeting: true, replies: ["Buen día, ¿cómo va?", "Buen día, ¿qué tal?", "Hola, buen día"], phrases: ["buen dia", "buenos dias", "buendia", "buenas y santas"] },
  buenasTardes: { greeting: true, replies: ["Buenas tardes, ¿cómo va?", "Buenas, ¿qué tal?", "Hola, ¿todo bien?"], phrases: ["buenas tardes", "buena tarde"] },
  buenasNoches: { greeting: true, replies: ["Buenas noches, ¿cómo va?", "Buenas, ¿qué tal?", "Hola, ¿todo bien?"], phrases: ["buenas noches", "buena noche"] },

  comoEstas: {
    replies: ["Todo bien, ¿vos qué tal?", "Bien, ¿vos?", "Acá ando, tranqui. ¿Y vos?"],
    phrases: [
      "como estas", "como andas", "como va", "como va todo", "como te va", "como venis", "como vas", "como andamos", "como estamos", "como estan", "como estas hoy", "como andas hoy", "como va hoy",
      "como anda", "como esta", "como va eso", "como va la vida", "como te trata la vida", "como andas vos", "como estas vos",
      "que tal", "que tal estas", "que tal andas", "que tal todo", "que onda", "que hay", "todo tranqui", "todo tranquilo", "todo en orden",
      "vos que tal", "vos como andas", "vos como estas", "y vos que tal", "y vos como andas", "y vos como estas", "vos todo bien", "y vos todo bien",
    ],
  },
  comoTeFue: {
    replies: ["Bien, tranqui. ¿Y el tuyo?", "Largo, pero bien. ¿El tuyo?", "Bien, ¿vos cómo andás?"],
    phrases: ["como estuvo tu dia", "como estuvo el dia", "como fue tu dia", "como va tu dia", "como va el dia", "como viene tu dia", "como viene el dia", "que tal tu dia", "que tal el dia", "como arrancaste el dia"],
  },
  queHaces: {
    replies: ["Acá, tranqui. ¿Vos?", "Nada en especial, ¿y vos?", "Todo tranqui por acá, ¿vos?"],
    phrases: ["que haces", "que estas haciendo", "que andas haciendo", "en que andas", "en que estas", "que contas", "que se cuenta", "que me contas", "que contas de nuevo", "que haces de lindo", "que hacias"],
  },
  queBuscas: {
    replies: ["Charlar y ver qué onda. ¿Vos?", "Por ahora charlar, ¿vos?", "¿Vos qué buscás?"],
    phrases: ["que buscas", "que buscas por aca", "que buscas por aqui", "que andas buscando", "que estas buscando", "que buscas en la app", "que onda que buscas"],
  },
  charlar: {
    replies: ["Dale, ¿cómo va?", "Sí, contame", "Dale, ¿qué contás?"],
    phrases: ["queres charlar", "queres hablar", "te va charlar", "tenes ganas de charlar", "podemos charlar", "podemos hablar", "te copa charlar", "charlamos un rato"],
  },
  pregunta: {
    replies: ["Sí, decime", "Dale, contame", "Sí, ¿qué pasó?"],
    phrases: ["te puedo hacer una pregunta", "puedo hacerte una pregunta", "te puedo preguntar algo", "puedo preguntarte algo", "te puedo hacer una consulta", "te hago una pregunta", "te hago una consulta", "una pregunta", "una consulta", "te puedo decir algo"],
  },
  estasAhi: { replies: ["Sí, acá estoy", "Acá estoy, ¿cómo va?", "Sí, decime"], phrases: ["estas ahi", "seguis ahi", "andas ahi", "hay alguien ahi"] },

  gracias: {
    replies: ["De nada", "No hay de qué", "¡A vos!"],
    phrases: ["gracias", "muchas gracias", "mil gracias", "muchisimas gracias", "te agradezco", "te lo agradezco", "gracias por contestar", "gracias por responder", "gracias por escribir", "gracias por escribirme", "gracias por avisar", "gracias por la onda", "gracias por la buena onda"],
  },
  cumplido: {
    replies: ["¡Gracias!", "Muchas gracias, ¿cómo va?", "Gracias, qué amable"],
    phrases: [
      "que lindo sos", "que linda sos", "que lindo que sos", "sos muy lindo", "sos muy linda", "sos re lindo", "sos re linda", "sos lindo", "sos linda", "sos hermoso", "sos hermosa", "sos guapo", "sos muy guapo",
      "que guapo", "que guapo sos", "que lindo perfil", "lindo perfil", "muy lindo perfil", "buen perfil", "me gusta tu perfil", "me gusto tu perfil", "me encanto tu perfil",
      "lindas fotos", "lindas tus fotos", "que lindas fotos", "muy lindas fotos", "me gustan tus fotos", "me gustaron tus fotos", "linda foto", "que linda foto", "linda sonrisa", "que linda sonrisa", "me gusta tu sonrisa", "me caes bien", "sos muy simpatico", "sos muy simpatica",
    ],
  },
  disculpa: {
    replies: ["No pasa nada", "Tranqui, todo bien", "No hay drama"],
    phrases: [
      "perdon", "perdona", "perdoname", "disculpa", "disculpame", "mil disculpas", "perdon la demora", "perdon por la demora", "disculpa la demora", "disculpa por la demora", "perdona la demora",
      "recien veo", "recien leo", "recien te leo", "recien veo tu mensaje", "recien veo el mensaje", "recien ahora veo", "perdon que tarde", "perdon que no conteste", "perdon que no te conteste", "perdon que no respondi", "no habia visto", "no habia visto tu mensaje", "no vi tu mensaje", "colgue", "me colgue", "se me paso",
    ],
  },
  gusto: { replies: ["Igualmente", "El gusto es mío", "Igualmente, ¿cómo va?"], phrases: ["un gusto", "mucho gusto", "un placer", "encantado", "encantada", "gusto en conocerte", "un gusto conocerte"] },
  fiestas: {
    replies: ["Igualmente, felices fiestas", "Gracias, para vos también", "Gracias, que la pases lindo"],
    phrases: ["felices fiestas", "feliz navidad", "feliz nochebuena", "feliz ano", "feliz ano nuevo", "feliz comienzo de ano", "que pases lindas fiestas", "que tengas lindas fiestas", "buen ano"],
  },

  descanses: { closing: true, replies: GOOD_NIGHT, phrases: ["que descanses", "descansa", "que duermas bien", "me voy a dormir", "me voy a acostar", "a dormir", "hasta manana", "hasta manana que descanses", "dulces suenos", "que tengas buena noche", "que tengas buenas noches", "linda noche", "que tengas linda noche"] },
  despedida: {
    closing: true,
    replies: ["Dale, hablamos", "Chau, que andes bien", "Hablamos, cuidate"],
    phrases: ["chau", "chauchis", "adios", "nos hablamos", "hablamos", "hablamos luego", "hablamos despues", "hablamos mas tarde", "hablamos manana", "despues hablamos", "luego hablamos", "seguimos hablando", "me voy", "me tengo que ir", "te dejo", "nos leemos", "hasta luego", "cuidate", "que andes bien", "un beso", "besos", "un abrazo", "abrazo", "saludos"],
  },
  buenDeseo: {
    closing: true,
    replies: ["Gracias, igualmente", "Igualmente, que andes bien", "Gracias, vos también"],
    phrases: ["que tengas buen dia", "que tengas un buen dia", "que tengas lindo dia", "que tengas un lindo dia", "lindo dia", "buen finde", "lindo finde", "que tengas buen finde", "que tengas lindo finde", "buen fin de semana", "buena semana", "que tengas buena semana", "linda semana", "exitos"],
  },

  // Sin respuestas propias: se leen según lo que se venía hablando (ver suggestReplies)
  todoBien: { replies: [], phrases: ["todo bien", "todo piola", "todo joya"] },
  bien: { replies: [], phrases: ["bien", "muy bien", "re bien", "bastante bien", "todo muy bien", "bien bien", "bien por suerte", "todo bien por suerte", "bien tranqui", "bien tranquilo", "aca tranqui", "aca tranquilo", "aca ando", "bien gracias", "muy bien gracias", "todo bien gracias"] },
  vuelta: { replies: [], phrases: ["y vos", "vos", "y tu", "y usted"] },
} satisfies Record<string, Rule>;

type Intent = keyof typeof RULES;
const ruleOf = (intent: Intent): Rule => RULES[intent];

/** Palabras que no cambian lo que se dijo. */
const FILLERS = ["che", "bro", "amigo", "amiga", "amix", "lindo", "linda", "guapo", "hermoso", "bonito", "capo", "genio", "rey", "corazon", "ah", "eh", "uh", "uy", "aja", "mm", "bueno", "ok", "dale", "si", "joya", "y"];

/** Cómo se escribe en el chat → cómo está en las frases. */
const SHORTHAND: Record<string, string> = {
  q: "que", k: "que", ke: "que", qe: "que", cm: "como", cmo: "como", komo: "como", tdo: "todo", bn: "bien", stas: "estas", tas: "estas",
  x: "por", ola: "hola", holi: "holis", wenas: "buenas", grax: "gracias", grasias: "gracias",
  dsp: "despues", mn: "manana", toy: "estoy", aki: "aqui", tranca: "tranqui",
};

/** Minúsculas, sin tildes, signos ni emojis, y sin letras repetidas ("Holaaa!!" → "hola"). */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => word.replace(/(\p{L})\1+/gu, "$1"))
    .map((word) => SHORTHAND[word] ?? word);
}

const LAUGH = /^(?:a?(?:j+[aei]+)+j*|(?:ha){2,}h?|(?:js)+j?)$/;
const PHRASES = new Map<string, Intent>();
for (const intent of Object.keys(RULES) as Intent[]) {
  for (const phrase of ruleOf(intent).phrases) PHRASES.set(words(phrase).join(" "), intent);
}
const LONGEST = Math.max(...[...PHRASES.keys()].map((phrase) => phrase.split(" ").length));
const IGNORED = new Set(FILLERS.flatMap(words));

/** Qué se dijo, en orden. `complete` es false si alguna palabra no es de ninguna frase conocida. */
function read(text: string): { intents: Intent[]; complete: boolean } {
  const list = words(text);
  const intents: Intent[] = [];
  let complete = true;
  for (let i = 0; i < list.length;) {
    let size = Math.min(LONGEST, list.length - i);
    while (size > 0 && !PHRASES.has(list.slice(i, i + size).join(" "))) size--;
    if (size > 0) {
      intents.push(PHRASES.get(list.slice(i, i + size).join(" "))!);
      i += size;
    } else {
      if (!IGNORED.has(list[i]) && !LAUGH.test(list[i])) complete = false;
      i++;
    }
  }
  return { intents: [...new Set(intents)], complete };
}

/** De cada lista, la primera; después la segunda de cada una… */
function interleave(lists: string[][]): string[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((list) => list[i] ?? [])).flat();
}

function candidates(said: Intent[], mine: Intent[], { fresh, talking, question }: { fresh: boolean; talking: boolean; question: boolean }): string[] {
  const isGreeting = (intent: Intent) => Boolean(ruleOf(intent).greeting);
  const greeted = mine.some(isGreeting);
  const asked = mine.some((intent) => intent === "comoEstas" || intent === "todoBien" || intent === "comoTeFue" || intent === "queHaces");

  // Las despedidas le ganan a todo. "Buenas noches" en medio de una charla también es una.
  const closings = said.filter((intent) => ruleOf(intent).closing);
  const goodNight = talking && !greeted && said.length === 1 && said[0] === "buenasNoches";
  if (closings.length > 0 || goodNight) {
    if (!fresh) return [];
    return goodNight ? GOOD_NIGHT : interleave(closings.map((intent) => ruleOf(intent).replies));
  }

  // "Todo bien" es la respuesta si acababas de preguntar, y si no, la pregunta
  const todoBienAnswers = said.includes("vuelta") || (asked && !question);
  const answered = said.includes("bien") || (said.includes("todoBien") && todoBienAnswers);
  const wanted = said.map((intent): Intent => (intent === "todoBien" && !answered ? "comoEstas" : intent));
  const questions = wanted.filter((intent) => !isGreeting(intent) && ruleOf(intent).replies.length > 0
    // En "bien, gracias" o "gracias, ¿cómo estás?" el gracias es de cortesía
    && !(intent === "gracias" && (answered || wanted.includes("comoEstas"))));

  // Lo último que preguntó va primero
  if (questions.length > 0) return interleave([...new Set(questions)].reverse().map((intent) => ruleOf(intent).replies));
  if (answered) return said.includes("vuelta") ? FINE_TOO : asked ? GLAD : [];
  if (said.includes("vuelta")) return [];

  const greetings = said.filter(isGreeting);
  if (greetings.length === 0) return [];
  if (greeted) return asked ? [] : AFTER_HELLO;
  return fresh ? ruleOf(greetings[greetings.length - 1]).replies : HELLO;
}

/**
 * Dos o tres respuestas cortas para lo último que escribió la otra persona, o ninguna.
 * `lines` son los mensajes de la charla, del más viejo al más nuevo.
 */
export function suggestReplies(lines: ChatLine[], now = Date.now()): string[] {
  let start = lines.length;
  while (start > 0 && !lines[start - 1].mine) start--;
  const theirs = lines.slice(start);
  if (theirs.length === 0 || theirs.length > MAX_LINES) return [];
  if (theirs.some((line) => line.text === null)) return [];
  const text = theirs.map((line) => line.text).join("\n");
  if (text.length > MAX_CHARS) return [];
  const { intents, complete } = read(text);
  if (!complete || intents.length === 0) return [];

  // Lo mío justo antes: si ya saludé o ya pregunté cómo anda
  let mineStart = start;
  while (mineStart > 0 && lines[mineStart - 1].mine) mineStart--;
  const mine = lines.slice(mineStart, start);
  const before = mine.length > 0 ? read(mine.map((line) => line.text ?? "").join("\n")).intents : [];
  const options = candidates(intents, before, {
    fresh: now - theirs[theirs.length - 1].at < FRESH_MS,
    talking: mine.length > 0 && theirs[0].at - mine[mine.length - 1].at < FRESH_MS,
    question: text.includes("?"),
  });

  // No ofrecer de nuevo lo que ya mandé hace poco
  const sent = new Set(lines.slice(-20).filter((line) => line.mine && line.text).map((line) => words(line.text!).join(" ")));
  const result = [...new Set(options)].filter((option) => !sent.has(words(option).join(" "))).slice(0, MAX_SUGGESTIONS);
  return result.length >= MIN_SUGGESTIONS ? result : [];
}

/** Todas las respuestas que se pueden sugerir (para revisarlas en las pruebas). */
export const ALL_REPLIES = [...new Set([
  ...(Object.keys(RULES) as Intent[]).flatMap((intent) => ruleOf(intent).replies),
  ...HELLO, ...GOOD_NIGHT, ...AFTER_HELLO, ...GLAD, ...FINE_TOO,
])];
