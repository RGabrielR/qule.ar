import assert from "node:assert/strict";
import { test } from "node:test";
import { canLearn, learnedFor, learnReply, MAX_HABITS, MAX_PENDING, type Habit } from "@mortero/shared/replyLearning";
import { suggestReplies, type ChatLine } from "@mortero/shared/replySuggestions";

const NOW = Date.parse("2026-12-23T22:00:00Z");
const DAY = 86_400_000;
const asked = (text: string, at = NOW): ChatLine[] => [{ mine: false, text, at: at - 60_000 }];

/** Contesta `replies` a `message`, cada una en la charla que le toca. */
function practice(message: string, replies: [reply: string, chat: string][], habits: Habit[] = [], at = NOW) {
  return replies.reduce((list, [reply, chat]) => learnReply(list, asked(message, at), reply, chat, at), habits);
}
const suggest = (habits: Habit[], message: string, at = NOW) => suggestReplies(asked(message, at), at, (kind) => learnedFor(habits, kind, at));
const MINE = "Todo piola, ¿vos qué onda?";

test("lo que se repite 3 veces con 2 personas aparece primero", () => {
  const habits = practice("hola, cómo estás?", [[MINE, "a"], ["todo piola vos que onda", "a"], [MINE, "b"]]);
  assert.deepEqual(suggest(habits, "cómo andás?"), [MINE, "Todo bien, ¿vos qué tal?", "Bien, ¿vos?"]);
  assert.ok(!suggest(habits, "gracias").includes(MINE), "solo para ese tipo de mensaje");
});

test("no alcanza con 2 veces ni con una sola persona", () => {
  assert.ok(!suggest(practice("cómo estás?", [[MINE, "a"], [MINE, "b"]]), "cómo estás?").includes(MINE));
  assert.ok(!suggest(practice("cómo estás?", [[MINE, "a"], [MINE, "a"], [MINE, "a"], [MINE, "a"]]), "cómo estás?").includes(MINE));
});

test("hasta que es una costumbre no se guarda el texto, y nunca el mensaje ni la charla", () => {
  const chat = "charla-con-tomi-123";
  const two = practice("hola, cómo estás?", [[MINE, chat], [MINE, "otra"]]);
  assert.equal(two.length, 1);
  assert.ok(!/piola|onda/i.test(JSON.stringify(two)));
  const three = practice("hola, cómo estás?", [[MINE, chat]], two);
  const saved = JSON.stringify(three);
  assert.ok(saved.includes("Todo piola"));
  assert.ok(!saved.includes(chat) && !/hola|estás/i.test(saved));
  assert.deepEqual(Object.keys(three[0]).sort(), ["key", "kind", "last", "text", "times"]);
});

test("también ordena primero una de las fijas si es la que más usa", () => {
  const habits = practice("gracias", [["No hay de qué", "a"], ["no hay de que!", "b"], ["No hay de qué", "c"]]);
  assert.deepEqual(suggest(habits, "gracias"), ["No hay de qué", "De nada", "¡A vos!"]);
});

test("nunca aprende datos, nombres, encuentros, sexo, salud ni insultos", () => {
  const never = [
    // teléfonos, mails, links, usuarios, direcciones, números
    "mi número es 1155554444", "11 5555 4444", "once quince cuarenta", "escribime a tomi@mail.com", "tomi arroba gmail", "https://qule.ar", "qule.ar/algo", "bit ly", "@tomi.ok", "mi insta es tomi_ok", "ig tomi",
    "Corrientes 1234", "vivo en Palermo", "acá en Caballito", "por Almagro", "a 5 cuadras", "tengo 32", "32 vos?", "8 y media", "２３", "①",
    // nombres, aunque sean palabras
    "soy Martín", "Todo bien, Martu", "me llamo Leo", "hola Sol", "soy Paz", "Tomi",
    // encuentros y lugares
    "en casa, venite", "acá en casa", "dale, venís?", "vení", "voy", "dale voy", "ya salgo", "nos vemos", "nos vemos mañana", "tengo lugar", "sin lugar", "cuando quieras", "dale, el sábado", "dale hoy", "paso por ahí", "en la cama", "en un telo", "tomamos algo", "juntémonos",
    // sexo
    "activo", "soy activo", "act", "pasivo", "pas vos?", "versátil", "acá caliente", "re caliente", "al palo", "con ganas", "a dormir con vos", "todo tuyo", "acá en bolas", "desnudo", "garchar", "coger", "cojer", "culo", "pija", "pito", "verga", "chota", "poronga", "leche", "acabo", "chupame", "te la chupo", "paja", "haciéndome una paja", "polla", "pollo", "ano", "por el año", "cola", "huevos", "morbo", "sexo", "xxx", "rico", "papi", "duro", "bien dura", "la tengo larga", "largo", "colgado",
    // salud, VIH y sustancias
    "indetectable", "soy indetectable", "vih", "hiv", "positivo", "negativo", "neg y con prep", "tomo prep", "tomando prep", "pep", "sin forro", "a pelo", "con condón", "testeado", "me testeé", "sífilis", "estoy enfermo", "en el médico", "resfriado", "antidepresivos", "tina", "chems", "popper", "tusi", "porro", "fumando",
    // insultos
    "puto", "puta", "hola perro", "sorete", "boludo", "gordo", "gil",
    // plata
    "cobro", "50 lucas", "te paso el alias", "mi cbu",
    // disfraces
    "todo bien \u{1F346}", "todo bien \u{1F351}", "todo bien \u{1F608}", "t e l e", "p1ja", "c.u.l.o", "todo\u200Bbien", "todo bien\npija", "todo_bien", "hоla",
    // cosas que no son una respuesta
    "", " ", "a", "?", "...", "jajaja", "\u{1F602}", "todo bien por acá, tranqui, descansando un rato y vos en qué andás",
  ];
  for (const reply of never) {
    assert.equal(canLearn(reply), false, reply);
    assert.deepEqual(practice("hola, cómo estás?", [[reply, "a"], [reply, "b"], [reply, "c"]]), [], reply);
  }
});

test("sí aprende respuestas comunes, como se escriben", () => {
  for (const reply of [MINE, "todo tranqui x acá, vos?", "Bieeen, vos q onda?", "acá laburando, vos?", "Cansado pero bien jaja", "todo bien \u{1F60A} vos?", "Acá, tomando mate", "Que descanses, hablamos mañana", "¡De nada, che!"]) {
    assert.equal(canLearn(reply), true, reply);
  }
});

test("no aprende de mensajes que las sugerencias no entienden", () => {
  for (const message of ["qué buscás?", "tenés lugar?", "de dónde sos?", "activo?", "hola soy Martín", "tenés vih?", "querés venir?"]) {
    assert.deepEqual(practice(message, [["todo bien", "a"], ["todo bien", "b"], ["todo bien", "c"]]), [], message);
  }
  const photo: ChatLine[] = [{ mine: false, text: null, at: NOW }];
  assert.deepEqual(learnReply([], photo, "Muy buena", "a", NOW), []);
  assert.deepEqual(learnReply([], [{ mine: true, text: "hola", at: NOW }], "todo bien", "a", NOW), [], "segundo mensaje propio");
  assert.deepEqual(practice("cómo estás? qué hacés?", [["todo bien", "a"]]), [], "dos preguntas: no se sabe cuál contestó");
  assert.deepEqual(practice("cómo estás?", [["hola", "a"]]), [], "el saludo no es la respuesta");
  assert.equal(practice("hola", [["Hola, hola", "a"]]).length, 1);
});

test("lo viejo se olvida y hay un tope", () => {
  const habits = practice("cómo estás?", [[MINE, "a"], [MINE, "b"], [MINE, "c"]]);
  assert.ok(suggest(habits, "cómo estás?", NOW + 80 * DAY).includes(MINE));
  assert.ok(!suggest(habits, "cómo estás?", NOW + 91 * DAY).includes(MINE));
  // Dos veces, y la tercera un mes y pico después: arranca de nuevo
  const pending = practice("cómo estás?", [[MINE, "a"], [MINE, "b"]]);
  assert.equal(practice("cómo estás?", [[MINE, "c"]], pending, NOW + 31 * DAY)[0].times, 1);

  const openers = ["Todo", "Bien", "Muy", "Re", "Acá", "Tranqui", "Medio", "Algo", "Siempre", "Igual"];
  const endings = ["bien", "tranqui", "genial", "cansado", "contento", "laburando", "leyendo", "mirando", "comiendo", "cocinando"];
  let many: Habit[] = [];
  for (const a of openers) for (const b of endings) many = practice("cómo estás?", [[`${a} ${b}`, "a"], [`${a} ${b}`, "b"], [`${a} ${b}`, "c"]], many);
  for (const a of openers) for (const b of endings) many = practice("gracias", [[`${a} ${b}`, "a"]], many);
  assert.equal(many.filter((h) => h.text).length, MAX_HABITS);
  assert.equal(many.filter((h) => !h.text).length, MAX_PENDING);
  assert.equal(suggest(many, "cómo estás?").length, 3);
});

test("lo guardado se revisa de nuevo antes de mostrarlo", () => {
  const tampered: Habit[] = [{ kind: "comoEstas", key: "x", times: 9, last: NOW, text: "vení a casa" }];
  assert.deepEqual(learnedFor(tampered, "comoEstas", NOW), []);
});
