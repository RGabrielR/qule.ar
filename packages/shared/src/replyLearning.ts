import { isGreetingKind, isOnlyGreeting, LAUGH, readTopics, replyKey, SHORTHAND, squeeze, tokens, type ChatLine } from "./replySuggestions.js";

/**
 * Aprender las respuestas que una persona repite, para sugerírselas. Todo esto corre y se guarda en su dispositivo
 * (apps/web/src/features/replies/learnedReplies.ts): nunca va al servidor.
 *
 * Cómo se aprende: la misma respuesta corta (sin contar tildes, signos ni mayúsculas) al mismo tipo de mensaje, al menos
 * MIN_TIMES veces y en dos charlas distintas. Hasta ese momento no se guarda el texto, solo una huella y la cuenta. De
 * la otra persona no se guarda nada: ni el mensaje ni quién es, solo el tipo ("preguntó cómo estás").
 *
 * Qué no se aprende: en vez de una lista de cosas prohibidas, que siempre queda corta, hay una de palabras permitidas
 * (SAFE). Si la respuesta tiene una sola palabra de afuera (un nombre, un barrio, un número, algo sexual o de salud), no
 * se guarda. Tampoco se aprende de los mensajes que las sugerencias no entienden.
 */
export type Habit = {
  /** Tipo de mensaje que contesta (Topic.kind). */
  kind: string;
  /** Huella de la respuesta, para reconocerla sin guardar el texto. */
  key: string;
  times: number;
  /** Última vez que se usó (ms). */
  last: number;
  /** Huella de la primera charla. Se borra en cuanto aparece una segunda. */
  chat?: string;
  /** El texto, recién cuando ya es una costumbre. */
  text?: string;
};

const MIN_TIMES = 3;
const MAX_LENGTH = 40;
const DAY = 86_400_000;
/** Una costumbre que no se usa en este tiempo se olvida. Lo que todavía no llegó a serlo, antes. */
const KEEP_MS = 90 * DAY;
const KEEP_PENDING_MS = 30 * DAY;
export const MAX_HABITS = 20;
export const MAX_PENDING = 40;

/**
 * Palabras comunes que no dicen nada de nadie. Sin verbos para verse o pedir ("vení", "venís", "voy", "quiero", "pasame"), sin
 * lugares ("casa", "cama", "acá cerca"), sin nombres (tampoco los que son palabras, como "sol", "paz" o "leo"), sin
 * partes del cuerpo, salud, días para quedar ni números. Antes de sumar una, pensá qué se puede armar con las que ya están:
 * "con" no está por "dormir con vos", ni "tuyo" por "todo tuyo".
 */
const SAFE = new Set(`
  hola holis buenas buenos buen buena bueno muy dia dias tarde tardes noche noches hey
  como que cual onda tal va estas andas anda contas haces andabas estuvo fue tu tus el la los las un una lo le te me se
  todo toda bien mal mejor peor re medio mas menos igual igualmente tambien siempre nunca tampoco
  tranqui tranquilo tranquila piola joya perfecto genial barbaro buenisimo excelente copado copada lindo linda lindos lindas
  aca ando andamos estoy estamos tirando llevandola por suerte ahi
  y o pero si no sin de del al a en para porque asi ya aun todavia recien ahora manana ayer despues luego rato semana finde
  vos yo mi nada algo especial nuevo poco mucho mucha muchas tanto
  gracias de nada hay drama problema pasa perdon disculpa tranca amable onda
  laburando trabajando estudiando descansando relajando leyendo cocinando comiendo cenando almorzando merendando desayunando
  mirando viendo escuchando tomando jugando ordenando limpiando haciendo fiaca mate mates cafe peli pelis serie series tele musica libro play
  laburo trabajo oficina estudio facu
  cansado cansada aburrido aburrida contento contenta ocupado ocupada fundido fundida sueno dormir dormi dormido dormida descansar descansa descanses duermas
  complicado complicada movido movida
  decime contame dale ok okey bueno claro obvio seguro exacto posta verdad
  alegro alegra gusto suena leve animo plan
  chau besos beso abrazo abrazos hablamos charlamos seguimos hasta cuidate cuida suerte exitos pases andes tengas disfruta provecho
  feliz felices fiestas navidad cumple
  frio lluvia lloviendo fin
  che bro amigo amiga genio capo ah eh uh uy mm aja xd
  app charla charlar charlando
`.trim().split(/\s+/));
const SAFE_SQUEEZED = new Set([...SAFE].map(squeeze));
/** Solo letras y puntuación de escribir. Nada de números, @, barras ni símbolos. */
const PLAIN_TEXT = /^[\p{L}\s.,;:!?¡¿…'"()-]+$/u;
const SAFE_EMOJI = /[\u{1F600}-\u{1F606}\u{1F609}\u{1F60A}\u{1F642}\u{1F643}\u{1F917}\u{1F923}\u{1F44B}\u{1F44D}\u{1F64C}\u{1F64F}\u{1F9C9}]/gu;

function isSafeWord(token: string): boolean {
  if (SAFE.has(token) || SAFE.has(SHORTHAND[token]) || LAUGH.test(token)) return true;
  // "bieeen", con tres iguales o más. Con dos no: "perro" no es "pero". Y "xxx" no es "x" ("por").
  return /(\p{L})\1\1/u.test(token) && SAFE_SQUEEZED.has(squeeze(token));
}

/** Si una respuesta se puede guardar. Ante la duda, no. */
export function canLearn(text: string): boolean {
  const clean = text.normalize("NFC").trim();
  if (clean.length < 2 || clean.length > MAX_LENGTH || clean.includes("\n")) return false;
  const letters = clean.replace(SAFE_EMOJI, "");
  if (!PLAIN_TEXT.test(letters)) return false;
  const list = tokens(letters);
  return list.length > 0 && list.every(isSafeWord) && !list.every((token) => LAUGH.test(token));
}

/** Huella corta (FNV-1a). No hace falta que sea secreta: lo que se puede guardar ya pasó por canLearn. */
function digest(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

const isKept = (habit: Habit, now: number) => now - habit.last < (habit.text ? KEEP_MS : KEEP_PENDING_MS);

/** Saca lo vencido y lo que pasa del tope; queda lo más reciente. */
function tidy(habits: Habit[], now: number): Habit[] {
  const recent = habits.filter((habit) => isKept(habit, now)).sort((a, b) => b.last - a.last);
  return [...recent.filter((h) => h.text).slice(0, MAX_HABITS), ...recent.filter((h) => !h.text).slice(0, MAX_PENDING)];
}

/**
 * Anota que la persona contestó `reply` en la charla `chat`. `lines` son los mensajes de antes de mandarla.
 * Devuelve la lista nueva, o la misma si no hay nada que aprender.
 */
export function learnReply(habits: Habit[], lines: ChatLine[], reply: string, chat: string, now = Date.now()): Habit[] {
  const topics = readTopics(lines, now);
  // Con dos preguntas juntas no se sabe cuál contestó
  if (topics.length !== 1 || !canLearn(reply)) return habits;
  const { kind } = topics[0];
  // "Hola" y en otro mensaje la respuesta de verdad
  if (isOnlyGreeting(reply) && !isGreetingKind(kind)) return habits;

  const text = reply.normalize("NFC").trim().replace(/\s+/g, " ");
  const key = digest(replyKey(text));
  const here = digest(chat);
  const known = habits.find((habit) => habit.kind === kind && habit.key === key && isKept(habit, now));
  const next: Habit = { kind, key, times: (known?.times ?? 0) + 1, last: now };
  if (!known || known.chat === here) next.chat = here;
  if (known?.text) next.text = known.text;
  else if (next.times >= MIN_TIMES && !next.chat) next.text = text;
  return tidy([next, ...habits.filter((habit) => !(habit.kind === kind && habit.key === key))], now);
}

/** Las respuestas aprendidas para un tipo de mensaje, de la más usada a la menos. */
export function learnedFor(habits: Habit[], kind: string, now = Date.now()): string[] {
  return habits
    // Se revisa de nuevo: si la lista de palabras se achica, lo viejo deja de aparecer
    .filter((habit) => habit.kind === kind && habit.text && isKept(habit, now) && canLearn(habit.text))
    .sort((a, b) => b.times - a.times || b.last - a.last)
    .map((habit) => habit.text!);
}
