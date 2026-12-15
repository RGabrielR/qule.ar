/**
 * Respuestas sugeridas para el chat entre dos personas. Son frases fijas y reglas: no hay ningún modelo, no se manda
 * nada a ningún lado y la sugerencia nunca copia texto del mensaje que llegó. A las fijas se suman las que la persona
 * repite, que se aprenden en su dispositivo (ver replyLearning.ts).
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
/** De las aprendidas, como mucho dos: siempre queda alguna de las fijas para variar. */
const MAX_LEARNED = 2;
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
  /** Cuenta en qué anda o comenta algo: se contesta solo si no preguntó nada. */
  comment?: boolean;
};

/** Un tipo de mensaje recibido ("preguntó cómo estás") y lo que se le puede contestar. */
export type Topic = { kind: string; replies: string[] };

const HELLO = ["Hola, ¿cómo va?", "Hola, ¿qué tal?", "Buenas, ¿todo bien?"];
const GOOD_NIGHT = ["Buenas noches, que descanses", "Que descanses", "Hasta mañana, que duermas bien"];
/** Ya se saludaron: lo que sigue es preguntar cómo anda. */
const AFTER_HELLO = ["¿Cómo va?", "¿Todo bien?", "¿En qué andás?"];
const GLAD = ["Me alegro", "¡Qué bueno!", "Me alegro, ¿qué contás?"];
const FINE_TOO = ["Todo bien también", "Bien, por suerte", "Acá ando, tranqui"];
/** Contó en qué anda y preguntó "¿y vos?". */
const DOING_TOO = ["Acá, tranqui", "Todo tranqui por acá", "Nada en especial"];

const RULES = {
  hola: { greeting: true, replies: HELLO, phrases: ["hola", "holis", "buenas", "hey", "hi", "hello", "hola hola", "muy buenas", "aloha", "holiwis", "holu", "hola de nuevo", "hola otra vez"] },
  buenDia: { greeting: true, replies: ["Buen día, ¿cómo va?", "Buen día, ¿qué tal?", "Hola, buen día"], phrases: ["buen dia", "buenos dias", "buendia", "buenas y santas", "muy buen dia", "muy buenos dias", "bonjour"] },
  buenasTardes: { greeting: true, replies: ["Buenas tardes, ¿cómo va?", "Buenas, ¿qué tal?", "Hola, ¿todo bien?"], phrases: ["buenas tardes", "buena tarde", "muy buenas tardes"] },
  buenasNoches: { greeting: true, replies: ["Buenas noches, ¿cómo va?", "Buenas, ¿qué tal?", "Hola, ¿todo bien?"], phrases: ["buenas noches", "buena noche", "muy buenas noches"] },

  comoEstas: {
    replies: ["Todo bien, ¿vos qué tal?", "Bien, ¿vos?", "Acá ando, tranqui. ¿Y vos?"],
    phrases: [
      "como estas", "como andas", "como va", "como va todo", "como te va", "como venis", "como vas", "como andamos", "como estamos", "como estan", "como estas hoy", "como andas hoy", "como va hoy",
      "como anda", "como esta", "como va eso", "como va la vida", "como te trata la vida", "como andas vos", "como estas vos",
      "que tal", "que tal estas", "que tal andas", "que tal todo", "que onda", "que hay", "que hay de nuevo", "que onda todo", "que onda vos",
      "como la llevas", "como la vas llevando", "como viene la mano", "como te sentis", "como te encontras", "como anda todo", "como esta todo", "como va tu vida", "como andas tanto tiempo",
      "vos que tal", "vos como andas", "vos como estas", "y vos que tal", "y vos como andas", "y vos como estas", "vos todo bien", "y vos todo bien", "vos bien", "y vos bien", "vos como venis", "y vos como venis",
    ],
  },
  comoTeFue: {
    replies: ["Bien, tranqui. ¿Y el tuyo?", "Largo, pero bien. ¿El tuyo?", "Bien, ¿vos cómo andás?"],
    phrases: ["como estuvo tu dia", "como estuvo el dia", "como fue tu dia", "como va tu dia", "como va el dia", "como viene tu dia", "como viene el dia", "que tal tu dia", "que tal el dia", "como arrancaste el dia", "como estuvo hoy el dia", "como te trato el dia", "que tal estuvo tu dia", "que tal estuvo el dia", "como termina tu dia"],
  },
  comoTeFueHoy: {
    replies: ["Bien, por suerte. ¿A vos?", "Bien, tranqui. ¿Y a vos?", "Día largo, pero bien. ¿Y vos?"],
    phrases: ["como te fue", "como te fue hoy", "que tal te fue", "que tal te fue hoy", "como te esta yendo", "como te ha ido", "como te viene yendo"],
  },
  comoDormiste: {
    replies: ["Bien, ¿vos?", "Re bien, ¿y vos?", "Podría ser mejor, ¿vos?"],
    phrases: ["como dormiste", "que tal dormiste", "dormiste bien", "descansaste", "descansaste bien", "como descansaste", "como amaneciste", "que tal amaneciste", "pudiste descansar", "pudiste dormir"],
  },
  elFinde: {
    replies: ["Tranqui, ¿el tuyo?", "Muy bien, ¿el tuyo?", "Cortito, pero bien. ¿El tuyo?"],
    phrases: ["como estuvo tu finde", "como estuvo el finde", "que tal tu finde", "que tal el finde", "como va el finde", "como va tu finde", "como viene el finde", "como viene tu finde", "como pasaste el finde", "como estuvo tu fin de semana", "que tal tu fin de semana", "como va tu semana", "como viene tu semana", "como va la semana", "que tal tu semana", "como arranco la semana", "como arrancaste la semana"],
  },
  tantoTiempo: {
    replies: ["¡Tanto tiempo! ¿Cómo va?", "Sí, ¿cómo andás?", "Todo bien, ¿vos qué contás?"],
    phrases: ["tanto tiempo", "cuanto tiempo", "como has estado", "que es de tu vida", "que fue de tu vida", "hace mucho que no hablamos", "hace banda que no hablamos"],
  },
  queHaces: {
    replies: ["Acá, tranqui. ¿Vos?", "Nada en especial, ¿y vos?", "Todo tranqui por acá, ¿vos?"],
    phrases: ["que haces", "que estas haciendo", "que andas haciendo", "en que andas", "en que estas", "que contas", "que se cuenta", "que me contas", "que contas de nuevo", "que haces de lindo", "que hacias", "que hacias de lindo", "en que andabas", "en que estabas", "que estabas haciendo", "que me contas de nuevo", "que novedades", "alguna novedad", "que se cuenta de nuevo"],
  },
  charlar: {
    replies: ["Dale, ¿cómo va?", "Sí, contame", "Dale, ¿qué contás?"],
    phrases: ["queres charlar", "queres hablar", "te va charlar", "tenes ganas de charlar", "podemos charlar", "podemos hablar", "te copa charlar", "charlamos un rato", "te pinta charlar", "pinta charlar", "queres que charlemos", "queres que hablemos", "puedo hablarte", "te puedo hablar"],
  },
  pregunta: {
    replies: ["Sí, decime", "Dale, contame", "Sí, ¿qué pasó?"],
    phrases: ["te puedo hacer una pregunta", "puedo hacerte una pregunta", "te puedo preguntar algo", "puedo preguntarte algo", "te puedo hacer una consulta", "te hago una pregunta", "te hago una consulta", "una pregunta", "una consulta", "te puedo decir algo", "te puedo contar algo", "puedo preguntarte", "te puedo preguntar", "puedo preguntar algo", "tengo una pregunta", "tengo una duda", "tengo una consulta", "te queria preguntar algo", "te queria consultar algo", "una duda", "te cuento algo"],
  },
  estasAhi: { replies: ["Sí, acá estoy", "Acá estoy, ¿cómo va?", "Sí, decime"], phrases: ["estas ahi", "seguis ahi", "andas ahi", "hay alguien ahi", "me lees", "estas o te fuiste"] },

  gracias: {
    replies: ["De nada", "No hay de qué", "¡A vos!"],
    phrases: ["gracias", "muchas gracias", "mil gracias", "muchisimas gracias", "te agradezco", "te lo agradezco", "gracias por contestar", "gracias por responder", "gracias por escribir", "gracias por escribirme", "gracias por avisar", "gracias por la onda", "gracias por la buena onda", "gracias igual", "gracias de nuevo", "gracias en serio", "gracias de verdad", "gracias por la charla", "gracias por el dato", "gracias por el toque", "gracias por todo", "gracias por agregarme", "sos muy amable", "que amable", "muy amable"],
  },
  cumplido: {
    replies: ["¡Gracias!", "Muchas gracias, ¿cómo va?", "Gracias, qué amable"],
    phrases: [
      "que lindo sos", "que linda sos", "que lindo que sos", "sos muy lindo", "sos muy linda", "sos re lindo", "sos re linda", "sos lindo", "sos linda", "sos hermoso", "sos hermosa", "sos guapo", "sos muy guapo",
      "que guapo", "que guapo sos", "que lindo perfil", "lindo perfil", "muy lindo perfil", "buen perfil", "me gusta tu perfil", "me gusto tu perfil", "me encanto tu perfil",
      "lindas fotos", "lindas tus fotos", "que lindas fotos", "muy lindas fotos", "me gustan tus fotos", "me gustaron tus fotos", "linda foto", "que linda foto", "linda sonrisa", "que linda sonrisa", "me gusta tu sonrisa", "me caes bien", "sos muy simpatico", "sos muy simpatica",
      "tenes linda sonrisa", "tenes una linda sonrisa", "tenes lindos ojos", "lindos ojos", "que lindos ojos", "tenes buena onda", "tenes muy buena onda", "que buena onda", "buena onda la tuya", "me gusta tu onda", "me gusta como escribis", "me gusta charlar con vos", "me gusta hablar con vos", "sos re copado", "sos re copada", "sos muy copado", "sos copado", "que copado", "copado tu perfil", "me gusta tu descripcion", "muy buena tu descripcion",
    ],
  },
  disculpa: {
    replies: ["No pasa nada", "Tranqui, todo bien", "No hay drama"],
    phrases: [
      "perdon", "perdona", "perdoname", "disculpa", "disculpame", "mil disculpas", "perdon la demora", "perdon por la demora", "disculpa la demora", "disculpa por la demora", "perdona la demora",
      "recien veo", "recien leo", "recien te leo", "recien veo tu mensaje", "recien veo el mensaje", "recien ahora veo", "perdon que tarde", "perdon que no conteste", "perdon que no te conteste", "perdon que no respondi", "no habia visto", "no habia visto tu mensaje", "no vi tu mensaje", "colgue", "me colgue", "se me paso", "estaba trabajando", "estaba laburando", "estaba durmiendo", "me habia dormido", "me quede dormido", "me quede dormida", "estaba ocupado", "estaba ocupada", "estaba a mil", "no tenia señal", "no tenia bateria", "me quede sin bateria", "perdon me dormi", "perdon me quede dormido", "perdon estaba ocupado", "recien ahora leo", "recien ahora te leo", "recien agarro el celu", "perdon que aparezca ahora",
    ],
  },
  gusto: { replies: ["Igualmente", "El gusto es mío", "Igualmente, ¿cómo va?"], phrases: ["un gusto", "mucho gusto", "un placer", "encantado", "encantada", "gusto en conocerte", "un gusto conocerte", "que bueno conocerte", "un gusto hablar con vos", "un gusto charlar con vos"] },
  fiestas: {
    replies: ["Igualmente, felices fiestas", "Gracias, para vos también", "Gracias, que la pases lindo"],
    phrases: ["felices fiestas", "feliz navidad", "feliz nochebuena", "feliz ano", "feliz ano nuevo", "feliz comienzo de ano", "que pases lindas fiestas", "que tengas lindas fiestas", "buen ano", "muy felices fiestas", "muy feliz navidad", "muy feliz ano", "feliz ano para vos", "feliz navidad para vos", "buen comienzo de ano", "que pases una linda navidad", "que tengas una linda navidad", "que pases lindo", "que la pases lindo", "que la pases bien"],
  },
  cumple: {
    replies: ["¡Muchas gracias!", "Gracias, qué lindo", "Gracias por acordarte"],
    phrases: ["feliz cumple", "feliz cumpleanos", "muy feliz cumple", "muy feliz cumpleanos", "feliz cumple atrasado"],
  },
  laApp: {
    replies: ["Está buena, ¿a vos?", "Por ahora bien, ¿a vos?", "Me gusta, ¿y a vos?"],
    phrases: ["que te parece la app", "que te esta pareciendo la app", "que onda la app", "que tal la app", "te gusta la app", "como te va con la app", "como venis con la app", "te esta gustando la app"],
  },
  nuevo: {
    replies: ["Qué bueno que te sumaste", "Bien ahí, ¿qué te parece?", "¿Y qué te va pareciendo?"],
    phrases: ["soy nuevo", "soy nueva", "soy nuevo por aca", "soy nueva por aca", "soy nuevo aca", "soy nuevo en la app", "soy nueva en la app", "recien me sumo", "recien empiezo", "recien arranco", "recien bajo la app", "recien me hice la cuenta", "es mi primera vez en la app"],
  },
  timido: {
    replies: ["Tranqui, sin apuro", "Todo bien, a tu ritmo", "No pasa nada"],
    phrases: ["soy timido", "soy timida", "soy medio timido", "soy medio timida", "soy un poco timido", "soy un poco timida", "me da verguenza", "me da un poco de verguenza", "no se que decir", "no se que escribir", "no soy bueno para esto", "soy malo para esto", "soy medio colgado"],
  },

  // Cuenta en qué anda o comenta algo (no preguntó nada)
  trabajando: {
    comment: true,
    replies: ["Que sea leve", "Uh, ánimo. ¿Te falta mucho?", "Dale, te dejo seguir"],
    phrases: ["trabajando", "laburando", "aca trabajando", "aca laburando", "aca en el laburo", "aca en el trabajo", "en el laburo", "en el trabajo", "estoy trabajando", "estoy laburando", "estoy en el laburo", "estoy en el trabajo", "laburando un poco", "trabajando un poco", "en la oficina", "estudiando", "aca estudiando", "estoy estudiando", "estudiando un poco", "en una reunion"],
  },
  plan: {
    comment: true,
    replies: ["Buen plan", "Qué lindo plan", "Suena bien"],
    phrases: [
      "mirando una peli", "mirando una serie", "mirando pelis", "mirando series", "mirando la tele", "viendo una peli", "viendo una serie", "viendo la tele", "viendo tele", "viendo series", "aca mirando una peli", "aca mirando una serie", "aca viendo una peli", "aca viendo una serie",
      "tomando mate", "tomando mates", "tomando unos mates", "aca tomando mate", "aca tomando unos mates", "tomando un cafe", "tomando cafe", "leyendo", "leyendo un poco", "leyendo un libro", "escuchando musica", "aca escuchando musica", "jugando a la play", "jugando un rato", "cocinando", "cocinando algo", "aca cocinando", "comiendo", "comiendo algo", "cenando", "almorzando", "merendando", "desayunando",
      "descansando", "aca descansando", "descansando un poco", "relajando", "aca relajando", "haciendo fiaca", "sin hacer nada", "haciendo nada", "paseando al perro", "ordenando un poco", "limpiando un poco",
    ],
  },
  cansado: {
    comment: true,
    replies: ["Uh, te entiendo", "¿Día largo?", "A descansar, entonces"],
    phrases: ["cansado", "cansada", "medio cansado", "medio cansada", "re cansado", "re cansada", "muy cansado", "muy cansada", "un poco cansado", "un poco cansada", "cansado pero bien", "cansada pero bien", "con sueno", "con mucho sueno", "muerto de sueno", "muerta de sueno", "estoy cansado", "estoy cansada", "estoy re cansado", "estoy re cansada", "estoy muerto", "estoy muerta", "estoy fundido", "dia largo", "un dia largo", "tuve un dia largo", "fue un dia largo", "que dia largo", "a mil", "aca a mil", "con mil cosas"],
  },
  aburrido: {
    comment: true,
    replies: ["Charlemos un rato", "¿Y qué contás?", "Uh, ¿día tranqui?"],
    phrases: ["aburrido", "aburrida", "aca aburrido", "aca aburrida", "medio aburrido", "medio aburrida", "re aburrido", "re aburrida", "un poco aburrido", "un poco aburrida", "estoy aburrido", "estoy aburrida", "embolado", "aca embolado", "que embole", "que aburrimiento"],
  },
  clima: {
    comment: true,
    replies: ["Tal cual", "Terrible, sí", "Sí, no se aguanta"],
    phrases: ["que calor", "que calor hace", "que calor que hace", "hace mucho calor", "hace un calor", "hace un calor terrible", "no se aguanta el calor", "no se banca el calor", "que frio", "que frio hace", "que frio que hace", "hace mucho frio", "que humedad", "que manera de llover", "como llueve", "que tormenta", "que dia feo", "que feo dia"],
  },
  viernes: {
    comment: true,
    replies: ["¡Por fin!", "Ya hacía falta", "Sí, al fin"],
    phrases: ["por fin viernes", "al fin viernes", "feliz viernes", "por fin es viernes", "ya es viernes", "por fin finde", "al fin finde", "por fin llego el finde", "se viene el finde", "ya casi es finde", "por fin sabado"],
  },
  meAlegro: {
    comment: true,
    replies: ["¿Vos qué contás?", "¿Y vos, en qué andás?", "¿Cómo viene tu día?"],
    phrases: ["me alegro", "me alegro mucho", "que bueno", "que bien", "buenisimo", "genial", "barbaro", "excelente", "me alegra", "que alegria", "bien ahi", "muy bueno"],
  },


  descanses: { closing: true, replies: GOOD_NIGHT, phrases: ["que descanses", "descansa", "que duermas bien", "me voy a dormir", "me voy a acostar", "a dormir", "hasta manana", "hasta manana que descanses", "dulces suenos", "que tengas buena noche", "que tengas buenas noches", "linda noche", "que tengas linda noche", "que tengas una linda noche", "que descanses bien", "que duermas lindo", "que duermas", "me voy a la cama", "me estoy durmiendo", "ya me duermo", "me caigo de sueno", "a descansar", "me voy a descansar", "que suenes lindo", "buenas noches que descanses", "hasta manana que duermas bien"] },
  despedida: {
    closing: true,
    replies: ["Dale, hablamos", "Chau, que andes bien", "Hablamos, cuidate"],
    phrases: ["chau", "chauchis", "adios", "nos hablamos", "hablamos", "hablamos luego", "hablamos despues", "hablamos mas tarde", "hablamos manana", "despues hablamos", "luego hablamos", "seguimos hablando", "me voy", "me tengo que ir", "te dejo", "nos leemos", "hasta luego", "cuidate", "que andes bien", "un beso", "besos", "un abrazo", "abrazo", "beso", "besito", "besitos", "un beso grande", "un abrazo grande", "abrazos", "chau chau", "nos estamos hablando", "nos escribimos", "te escribo despues", "te escribo luego", "te escribo manana", "te hablo despues", "te hablo luego", "te hablo manana", "despues te escribo", "despues te hablo", "despues seguimos", "seguimos despues", "seguimos luego", "seguimos manana", "me voy yendo", "me tengo que ir a trabajar", "me voy a trabajar", "me voy a laburar", "sigo laburando", "sigo trabajando", "vuelvo al laburo", "vuelvo al trabajo", "te dejo descansar", "te dejo tranquilo", "un gusto charlar"],
  },
  buenDeseo: {
    closing: true,
    replies: ["Gracias, igualmente", "Igualmente, que andes bien", "Gracias, vos también"],
    phrases: ["que tengas buen dia", "que tengas un buen dia", "que tengas lindo dia", "que tengas un lindo dia", "lindo dia", "buen finde", "lindo finde", "que tengas buen finde", "que tengas lindo finde", "buen fin de semana", "buena semana", "que tengas buena semana", "linda semana", "exitos", "que tengas una linda semana", "que tengas linda semana", "que tengas un buen finde", "que tengas un lindo finde", "que tengas una linda tarde", "que tengas linda tarde", "linda tarde", "que tengas buena tarde", "que siga bien tu dia", "que siga lindo tu dia", "suerte", "mucha suerte", "suerte con eso", "que te vaya bien", "que te vaya lindo", "buen provecho", "provecho", "que disfrutes", "disfruta"],
  },

  // Sin respuestas propias: se leen según lo que se venía hablando (ver suggestReplies)
  todoBien: { replies: [], phrases: ["todo bien", "todo piola", "todo joya", "todo tranqui", "todo tranquilo", "todo en orden", "todo ok", "todo de diez", "todo perfecto"] },
  bien: { replies: [], phrases: ["bien", "muy bien", "re bien", "bastante bien", "todo muy bien", "bien bien", "bien por suerte", "todo bien por suerte", "bien tranqui", "bien tranquilo", "aca tranqui", "aca tranquilo", "aca ando", "bien gracias", "muy bien gracias", "todo bien gracias", "perfecto", "de diez", "aca andamos", "ahi andamos", "ahi ando", "tirando", "aca tirando", "aca estamos", "aca estoy", "tranqui", "tranquilo", "tranquila", "mejor ahora", "no me quejo", "no me puedo quejar", "bien dentro de todo", "dentro de todo bien", "mas o menos bien", "super bien", "super", "barbaro gracias", "todo bien por aca", "bien por aca", "todo tranqui por aca", "aca todo bien", "aca bien", "yo bien", "yo todo bien", "por suerte bien", "bien dia tranqui"] },
  vuelta: { replies: [], phrases: ["y vos", "vos", "y tu", "y usted", "y por ahi", "por ahi", "y por alla", "y a vos", "a vos", "y el tuyo", "el tuyo"] },
} satisfies Record<string, Rule>;

type Intent = keyof typeof RULES;
const ruleOf = (intent: Intent): Rule => RULES[intent];

/** Palabras que no cambian lo que se dijo. */
const FILLERS = ["che", "bro", "amigo", "amiga", "amix", "lindo", "linda", "guapo", "hermoso", "bonito", "capo", "genio", "rey", "corazon", "ah", "eh", "uh", "uy", "aja", "mm", "bueno", "ok", "dale", "si", "joya", "y", "nada", "aca", "ahora"];

/** Cómo se escribe en el chat → cómo está en las frases. */
export const SHORTHAND: Record<string, string> = {
  q: "que", k: "que", ke: "que", qe: "que", cm: "como", cmo: "como", komo: "como", tdo: "todo", bn: "bien", stas: "estas", tas: "estas",
  x: "por", ola: "hola", holi: "holis", wenas: "buenas", grax: "gracias", grasias: "gracias",
  dsp: "despues", mn: "manana", toy: "estoy", aki: "aqui", tranca: "tranqui",
};

/** Minúsculas, sin tildes, signos ni emojis. */
export const tokens = (text: string): string[] =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Sin letras repetidas: "holaaa" → "hola". */
export const squeeze = (token: string) => token.replace(/(\p{L})\1+/gu, "$1");

const words = (text: string) => tokens(text).map(squeeze).map((word) => SHORTHAND[word] ?? word);
/** Dos textos con la misma clave dicen lo mismo, aunque cambien las tildes, los signos o las mayúsculas. */
export const replyKey = (text: string) => words(text).join(" ");

export const LAUGH = /^(?:a?(?:j+[aei]+)+j*|(?:ha){2,}h?|(?:js)+j?)$/;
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

const topic = (intent: Intent): Topic => ({ kind: intent, replies: ruleOf(intent).replies });
const isGreeting = (intent: Intent) => Boolean(ruleOf(intent).greeting);

function topicsFor(said: Intent[], mine: Intent[], { fresh, talking, question }: { fresh: boolean; talking: boolean; question: boolean }): Topic[] {
  const greeted = mine.some(isGreeting);
  const asked = mine.some((intent) => ["comoEstas", "todoBien", "comoTeFue", "comoTeFueHoy", "queHaces"].includes(intent));

  // Las despedidas le ganan a todo. "Buenas noches" en medio de una charla también es una.
  const closings = said.filter((intent) => ruleOf(intent).closing);
  const goodNight = talking && !greeted && said.length === 1 && said[0] === "buenasNoches";
  if (closings.length > 0 || goodNight) {
    if (!fresh) return [];
    return goodNight ? [topic("descanses")] : closings.map(topic);
  }

  // "Todo bien" es la respuesta si acababas de preguntar, y si no, la pregunta
  const askedBack = said.includes("vuelta");
  const answered = said.includes("bien") || (said.includes("todoBien") && (askedBack || (asked && !question)));
  const wanted = new Set(said.map((intent): Intent => (intent === "todoBien" && !answered ? "comoEstas" : intent)));
  const main = [...wanted].filter((intent) => !isGreeting(intent) && ruleOf(intent).replies.length > 0);
  const comments = main.filter((intent) => ruleOf(intent).comment);
  const questions = main.filter((intent) => !ruleOf(intent).comment
    // En "bien, gracias" o "gracias, ¿cómo estás?" el gracias es de cortesía
    && !(intent === "gracias" && (answered || askedBack || wanted.has("comoEstas"))));

  // Lo último que preguntó va primero
  if (questions.length > 0) return questions.reverse().map(topic);
  if (askedBack) {
    if (answered) return [{ kind: "yoTambien", replies: FINE_TOO }];
    return comments.length > 0 ? [{ kind: "yoHago", replies: DOING_TOO }] : [];
  }
  if (comments.length > 0) return [topic(comments[comments.length - 1])];
  if (answered) return asked ? [{ kind: "estaBien", replies: GLAD }] : [];

  const greetings = said.filter(isGreeting);
  if (greetings.length === 0) return [];
  if (greeted) return asked ? [] : [{ kind: "yaSaludo", replies: AFTER_HELLO }];
  return [topic(fresh ? greetings[greetings.length - 1] : "hola")];
}

/**
 * Qué tipo de mensaje es lo último que escribió la otra persona, del más importante al menos. Vacío si lo último es
 * propio, si no es texto o si no se entendió todo. `lines` son los mensajes, del más viejo al más nuevo.
 */
export function readTopics(lines: ChatLine[], now = Date.now()): Topic[] {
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
  return topicsFor(intents, before, {
    fresh: now - theirs[theirs.length - 1].at < FRESH_MS,
    talking: mine.length > 0 && theirs[0].at - mine[mine.length - 1].at < FRESH_MS,
    question: text.includes("?"),
  });
}

/** Si el texto es solo un saludo: no contesta otra cosa que un saludo. */
export function isOnlyGreeting(text: string): boolean {
  const { intents } = read(text);
  return intents.length > 0 && intents.every(isGreeting);
}
export const isGreetingKind = (kind: string) => kind === "yaSaludo" || (kind in RULES && isGreeting(kind as Intent));

/**
 * Dos o tres respuestas cortas para lo último que escribió la otra persona, o ninguna.
 * `learned` da las respuestas que la persona suele usar para ese tipo de mensaje: van primero.
 */
export function suggestReplies(lines: ChatLine[], now = Date.now(), learned: (kind: string) => string[] = () => []): string[] {
  const options = interleave(readTopics(lines, now).map(({ kind, replies }) => [...learned(kind).slice(0, MAX_LEARNED), ...replies]));
  // No ofrecer dos iguales ni lo que ya mandé hace poco
  const used = new Set(lines.slice(-20).filter((line) => line.mine && line.text).map((line) => replyKey(line.text!)));
  const result = options.filter((option) => {
    const key = replyKey(option);
    return !used.has(key) && used.add(key);
  }).slice(0, MAX_SUGGESTIONS);
  return result.length >= MIN_SUGGESTIONS ? result : [];
}

/** Todas las respuestas que se pueden sugerir (para revisarlas en las pruebas). */
export const ALL_REPLIES = [...new Set([
  ...(Object.keys(RULES) as Intent[]).flatMap((intent) => ruleOf(intent).replies),
  ...AFTER_HELLO, ...GLAD, ...FINE_TOO, ...DOING_TOO,
])];
