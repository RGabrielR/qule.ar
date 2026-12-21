// Temas y zonas de los grupos: proponerlos a partir del nombre y la descripción, y entender lo que alguien escribe en
// el buscador ("jugar a la pelota" es fútbol, "Salta" trae después Jujuy y Tucumán). Solo lo usa el API.
//
// Este archivo es público: acá van solo palabras generales, barrios y ciudades. Nunca un lugar de encuentro puntual ni el
// nombre de un grupo, porque expone a la gente que va ahí.
//
// Son reglas por palabras, no un modelo: se equivocan a veces. Por eso quien administra el grupo puede cambiar las
// etiquetas y su elección queda. La salud (VIH) y las drogas no se etiquetan nunca: esos grupos se encuentran por su nombre.

/** Sin tildes, en minúsculas y con los espacios juntos. Tiene que coincidir con `searchable` en routes/groups.ts. */
export const plain = (text: string) =>
  text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

type Topic = {
  tag: string;
  /** Lo que alguien puede escribir para encontrar el tema. */
  search: string[];
  /** Qué palabras del nombre o la descripción (ya sin tildes) ponen el tema. */
  match: RegExp;
  /** Solo cuenta si está en el nombre. */
  nameOnly?: boolean;
  /** Aparece mucho de pasada en las descripciones: desde ahí, solo cuenta si no hay otro tema. */
  weak?: boolean;
};

const TOPICS: Topic[] = [
  { tag: "#politica", nameOnly: true,
    search: ["politica", "militancia", "activismo", "peronismo", "peronistas", "libertarios", "izquierda", "derecha", "progresistas"],
    match: /politic|militan|peronis|kirchner|\bkuka+s?\b|progresis|zurd|libertari|comunis|socialis|troskis|bregman|milei|activismo|de derecha|de izquierda/ },
  { tag: "#futbol", search: ["futbol", "fulbo", "fulbito", "pelota", "jugar a la pelota", "hinchas", "cancha", "boca", "river", "racing", "san lorenzo"],
    match: /\bfutbol|boca juniors|\bbostero|river plate|\bmillonarios\b|\bcai\b|(?:club|atletico) independiente|\bhinchas?\b/ },
  { tag: "#deporte",
    search: ["deporte", "gym", "gimnasio", "entrenar", "correr", "running", "voley", "volley", "rugby", "natacion", "nadar", "pileta de natacion", "yoga", "tenis", "padel", "basquet", "crossfit", "trekking", "bici", "kayak", "calistenia"],
    match: /\bfutbol|voley|volley|\brugb|natacion|crossfit|\bgym|gimnasio|sport ?club|megatlon|smart ?fit|\bfiter|\bon ?fit|viva gym|bestclub|calistenia|\bbikers?\b|ciclis|kayak|trekking|\byoga|\bdeport(?!istas hombres)|running|entrenar|entrenen|basquet|\btenis\b|\bpadel\b|sportfit|mochiler/ },
  { tag: "#juegos", search: ["juegos", "videojuegos", "jueguitos", "gamer", "gaming", "play", "playstation", "xbox", "consola", "juegos de mesa", "pokemon", "lol"],
    match: /gaymer|gamer|gaming|videojuego|pokemon|league of|\blol\b|fortnite|overwatch|valorant|counter strike|genshin|elden ring|nintendo|roblox|dead by daylight|wild ri[ft]|magic the|\bd&d\b|juegos? de mesa|marvel rivals/ },
  { tag: "#cine-y-series", search: ["cine", "pelicula", "peli", "series", "anime", "manga", "comics", "netflix", "otaku"],
    match: /\bcine\b(?! (?:ideal|porno|hombre))|cinefil|pelicula|\bpelis?\b|\bseries\b|letterbox|otaku|\banime|\bmangas?\b|manhwa|\bcomic|star trek|simpson|\bmarvel\b(?! rivals)|drag race|eurovision/ },
  { tag: "#lectura", search: ["lectura", "libro", "leer", "literatura", "club de lectura", "poesia"],
    match: /lectura|literari|literatura|\blibros?\b|\breading\b|poesia/ },
  { tag: "#musica-y-arte", search: ["musica", "recitales", "bandas", "arte", "dibujo", "diseno", "fotografia", "pop", "cumbia"],
    match: /\bmusic|meloman|k-?pop|popheads|swiftie|recital|playlist|\bartistas?\b|\barte\b|cumbi|punkie|dibujo|fotografia|arquitectura/ },
  { tag: "#furros", search: ["furros", "furry", "furries"], match: /\bfurr(?:o|y|i)|yiff/ },
  { tag: "#trabajo-y-estudio", search: ["trabajo", "laburo", "empleo", "facultad", "facu", "universidad", "estudiantes", "estudiar", "programacion", "tecnologia"],
    match: /\blaburo|\btrabajo\b|\bempleo|\bdevs?\b|\btech\b|tecnologia|facultad|universidad|universitari|estudiantes|\bunla\b|\bunq\b|\bunlp\b|\bunlam\b|\bfadu\b|\bffyb\b|\bunc\b|programador/ },
  { tag: "#pool-party", search: ["pool party", "pileta", "pelopincho"], match: /\bpool part|\bpiletas?\b(?! de natacion)|pelopincho/ },
  { tag: "#pareja-y-citas", search: ["pareja", "novio", "citas", "amor", "romance", "algo serio"],
    match: /\bcitas\b|romance|\b1?amor\b|\bparejas?\b|\bnovios?\b|monogam|\bsolteros?\b|relacion seria/ },
  { tag: "#cruising-y-saunas", search: ["cruising", "tetera", "sauna", "ciber", "banos"],
    match: /\bcruising|\bcr[ui]+[sz]+i(?:ng|gn)\b|\bteteras?\b|\bsaunas?\b|\bsauneros|\bciber\b/ },
  { tag: "#pajas", search: ["paja", "pajero", "pajas cruzadas"], match: /\bpaja|\bpajer/ },
  { tag: "#orgias-y-trios", search: ["orgia", "trio", "fiesta", "bukkake", "gang bang", "swinger"],
    match: /\borgias?\b|gang ?bang|bukkake|\btrios?\b|swinger|cumdump|partuza|\benfiest/ },
  { tag: "#dotados", search: ["dotado", "pijon", "pijudo", "xl"], match: /\bdotad|\bpijon|\bpijud|\bxx?l\b|\bvergon/ },
  { tag: "#sexting", search: ["sexting", "chat hot", "nudes", "relatos", "videollamada", "virtual", "telegram"],
    match: /sext|chat hot|\bnudes?\b|videollam|video ?call|\brelatos?\b|historias calientes|\bsexys?\b|snapchat|\btelegram\b|\bsignal\b|\bvirtual|\bwebcam|\bx cam\b|rol(?:eplay| hot)/ },
  { tag: "#porno", search: ["porno", "pornografia", "onlyfans", "videos", "streamers", "creadores de contenido"],
    match: /\bporno?\b|pornhub|only ?fans|\bof creators|contenido (?:grabar|redes)|creadores de contenido|\bstreamers?\b|\bwebcam|\bgooners?\b|hentai/ },
  { tag: "#fetiches", search: ["fetiche", "fetish", "bdsm", "sumiso", "dominante", "kink", "pies", "cuero", "leather"],
    match: /fetich|fetish|\bbdsm\b|sumis[oa]|\bdoms?\b|dominaci|dominante|dominando|\bamos? y|\besclavo|\bpies\b|axila|sobaco|\bolor(?:es)?\b|calzon chino|ropa interior|chastity|fisting|pissing|meado|\bscat\b|\bfarts\b|spanking|shibari|\bcuero\b|leather|\blatex\b|\btangas?\b|lenceria|\w*pups\b|cuckold|\bcuck\b|cornudo|\buniform(?:es|ados)\b|\bbotas\b|cosquill|tickling|\bkinks?\b|humillaci|medias usadas|feeder|\bbulge\b|nippl|pezones|tetas|hipnosis|lift and carry|gagging|\bsissy\b|gutpunch|clastomania|glory ?hole/ },
  { tag: "#nudismo", search: ["nudismo", "nudista", "playa nudista", "naturismo", "exhibicionismo"], match: /nudis|naturis|exhibi|\bexhib\b|voyeu?r/ },
  { tag: "#osos-y-cuerpos", search: ["osos", "oso", "cazador", "twink", "musculosos", "gordos", "peludos", "velludos"],
    match: /\bosos?\b|\bcazadores\b(?! de het)|chubby|\bgord(?:o|ito)s?\b|\bvelludos?\b|\bpelud(?:o|ito)s?\b|\btwinks?\b|\bmusculo|\bmuscle\b|\bnutrias?\b|\botters?\b|\baltos (?:x|y)\b|\bbears?\b/ },
  { tag: "#trans-y-no-binaries", search: ["trans", "travesti", "no binarie", "t4t", "femboy"],
    match: /\btrans\b|\btrans(?:man|masc|femen|genero)|\btrav[eo]s|\btravxs|\bt4t\b|femboy|no binari|\bftm\b/ },
  { tag: "#bi-y-curiosos", weak: true, search: ["bisexual", "hetero curioso", "curiosos", "tapado", "heteros"],
    match: /\bbi\b|bisex|\bbisx\b|\bheteros?\b|hetero ?curios|\bcurios[oa]s?\b|\btapados?\b|de closet/ },
  { tag: "#por-edad", weak: true, search: ["maduros", "jovenes", "daddy", "mayores"],
    match: /\bmadur[oa]s?\b|[+-] ?[2-6][05]\b|\bjovenes\b|\b[2-6]\d ?a ?[2-7]\d\b|\bdad+ys?\b|\bmas (?:de )?[4-7]0\b|de [3-6]0 en adelante|\bveteranos?\b/ },
  { tag: "#salidas", weak: true, search: ["salidas", "salir", "amigos", "amistad", "juntadas", "previa", "after", "boliche", "joda"],
    match: /amistad|\bamig[oax]s?\b|\bamix\b|\bjuntad(?:a|ita)s?\b(?! (?:de )?paj)|\bsalidas?\b|\bsalimos\b|\bprevias?\b|\bafters?\b|boliche|\bde joda\b/ },
];

type Zone = { tag: string; name: string; search: string[]; match: RegExp; near: string[] };

const ZONES: Zone[] = [
  { tag: "#caba", name: "CABA", near: ["#gba-norte", "#gba-sur", "#gba-oeste", "#gba"],
    search: ["caba", "capital", "capital federal", "ciudad de buenos aires", "palermo", "recoleta", "caballito", "almagro", "belgrano", "microcentro"],
    match: /\bcaba\b|capital federal|palermo|recoleta|caballito|\balmagro\b|\bbelgrano\b(?! norte)|\bsaavedra\b|villa urquiza|\bdevoto\b|microcentro|\bbarracas\b|san telmo|parque centenario|parque patricios|\babasto\b|\bboedo\b|villa crespo|\bfadu\b|coghlan|canitas/ },
  { tag: "#gba-norte", name: "Zona Norte", near: ["#caba", "#gba-oeste", "#gba"],
    search: ["zona norte", "vicente lopez", "san isidro", "tigre", "pilar", "escobar", "san miguel", "san martin"],
    match: /vte\.? ?lopez|vicente lopez|san isidro|\btigre\b|\bpilar\b|\bescobar|san fernando|san martin(?! de t)|\bsanma|san miguel(?! del monte)|grand bourg|villa ballester|\bjcp\b|\bcampana\b|\bzarate\b|villa bosch/ },
  { tag: "#gba-sur", name: "Zona Sur", near: ["#caba", "#la-plata", "#gba"],
    search: ["zona sur", "quilmes", "berazategui", "lanus", "avellaneda", "lomas", "lomas de zamora", "varela", "ezeiza"],
    match: /quilmes|berazategui|\bvarela\b|\blanus\b|avellaneda|lomas de zamora|\by lomas\b|banfield|ezeiza|canuelas|\bglew\b|adrogue|almirante brown|rafael calzada|ingeniero budge|san vicente(?!, mis)|\bunla\b|\bunq\b|ezpeleta|villa albertina/ },
  { tag: "#gba-oeste", name: "Zona Oeste", near: ["#caba", "#gba-norte", "#gba"],
    search: ["zona oeste", "moron", "merlo", "moreno", "ramos mejia", "san justo", "caseros", "tres de febrero"],
    match: /\bmoron\b|\bmerlo\b|\bmoreno\b|ramos mejia|san justo|\bunlam\b|\bcaseros\b|tres de febrero|\bpalomar\b|ituzaingo|castelar|tablada|laferrere|\blujan\b|villa luzuriaga/ },
  { tag: "#gba", name: "Gran Buenos Aires", near: ["#caba", "#gba-norte", "#gba-sur", "#gba-oeste"],
    search: ["gba", "amba", "conurbano", "gran buenos aires"], match: /\bgba\b|\bamba\b|conurbano|\bbs ?as\b|\bbsas|buenos aires/ },
  { tag: "#la-plata", name: "La Plata", near: ["#gba-sur", "#caba"], search: ["la plata", "city bell"], match: /\bla plata\b|\blp\b|\bunlp\b|city bell/ },
  { tag: "#provincia-de-buenos-aires", name: "Provincia de Buenos Aires", near: ["#la-plata", "#la-pampa"],
    search: ["mar del plata", "mardel", "costa atlantica", "bahia blanca", "tandil", "pinamar"],
    match: /mar del plata|\bmardel\b|\bmdq\b|\bmdp\b|miramar|pinamar|costa argentina|bahia blan|tandil|pergamino|chivilcoy|bragado|chascomus|san miguel del monte/ },
  { tag: "#cordoba", name: "Córdoba", near: ["#santa-fe", "#san-luis", "#santiago-del-estero", "#la-rioja"],
    search: ["cordoba", "cba", "carlos paz", "rio cuarto", "villa maria"],
    match: /\bcordob|\bcba\b|\bunc\b|carlos paz|rio cuarto|villa maria|alta gracia|sierras chicas|traslasierra/ },
  { tag: "#santa-fe", name: "Santa Fe", near: ["#entre-rios", "#cordoba", "#chaco"], search: ["santa fe", "rosario", "rafaela"],
    match: /santa fe\b|\bsta\.? ?fe\b|\bstafe\b|\brosario|rosarin|rafaela|reconquista/ },
  { tag: "#entre-rios", name: "Entre Ríos", near: ["#santa-fe", "#corrientes", "#uruguay"], search: ["entre rios", "parana", "gualeguaychu"],
    match: /entre rios|\bparana\b(?! de las)|concepcion del uruguay|\bcdelu\b|gualeguay/ },
  { tag: "#corrientes", name: "Corrientes", near: ["#chaco", "#misiones", "#entre-rios"], search: ["corrientes"], match: /corrientes|\bctes\b/ },
  { tag: "#misiones", name: "Misiones", near: ["#corrientes", "#paraguay"], search: ["misiones", "posadas", "iguazu"], match: /\bmisiones\b|\bposadas\b|iguazu/ },
  { tag: "#chaco", name: "Chaco", near: ["#corrientes", "#formosa", "#santa-fe"], search: ["chaco", "resistencia"], match: /\bchaco\b|\bresistencia\b|charata/ },
  { tag: "#formosa", name: "Formosa", near: ["#chaco", "#salta", "#paraguay"], search: ["formosa"], match: /\bformosa\b/ },
  { tag: "#salta", name: "Salta", near: ["#jujuy", "#tucuman", "#santiago-del-estero", "#catamarca"], search: ["salta"], match: /(?:\b|_)salta\b|\bnorte arg\b/ },
  { tag: "#jujuy", name: "Jujuy", near: ["#salta", "#tucuman"], search: ["jujuy"], match: /\bjujuy\b|\bnorte arg\b/ },
  { tag: "#tucuman", name: "Tucumán", near: ["#salta", "#santiago-del-estero", "#catamarca", "#jujuy"], search: ["tucuman"], match: /\btucuman|\bnorte arg\b/ },
  { tag: "#santiago-del-estero", name: "Santiago del Estero", near: ["#tucuman", "#salta", "#cordoba", "#chaco"], search: ["santiago del estero"], match: /santiago del estero/ },
  { tag: "#catamarca", name: "Catamarca", near: ["#tucuman", "#la-rioja", "#santiago-del-estero"], search: ["catamarca"], match: /catamarca/ },
  { tag: "#la-rioja", name: "La Rioja", near: ["#catamarca", "#san-juan", "#cordoba"], search: ["la rioja"], match: /la rioja/ },
  { tag: "#mendoza", name: "Mendoza", near: ["#san-juan", "#san-luis"], search: ["mendoza", "san rafael"], match: /\bmendoza|\bmza\b|san rafael|malargue|godoy cruz/ },
  { tag: "#san-juan", name: "San Juan", near: ["#mendoza", "#la-rioja", "#san-luis"], search: ["san juan"], match: /\bsan juan\b/ },
  { tag: "#san-luis", name: "San Luis", near: ["#mendoza", "#cordoba", "#san-juan"], search: ["san luis"], match: /\bsan luis\b(?! potosi)/ },
  { tag: "#neuquen", name: "Neuquén", near: ["#rio-negro", "#mendoza"], search: ["neuquen"], match: /neuquen|\bnqn\b|junin de los andes/ },
  { tag: "#rio-negro", name: "Río Negro", near: ["#neuquen", "#chubut"], search: ["rio negro", "bariloche", "cipolletti"], match: /rio negro|bariloche|cipolletti|\bcipo\b/ },
  { tag: "#chubut", name: "Chubut", near: ["#rio-negro", "#santa-cruz"], search: ["chubut", "puerto madryn", "comodoro"], match: /chubut|madryn|comodoro rivadavia/ },
  { tag: "#santa-cruz", name: "Santa Cruz", near: ["#chubut", "#tierra-del-fuego"], search: ["santa cruz", "calafate", "rio gallegos"], match: /santa cruz|calafate|rio gallegos/ },
  { tag: "#tierra-del-fuego", name: "Tierra del Fuego", near: ["#santa-cruz"], search: ["tierra del fuego", "ushuaia", "rio grande"], match: /tierra del fuego|ushuaia|rio grande/ },
  { tag: "#la-pampa", name: "La Pampa", near: ["#provincia-de-buenos-aires", "#san-luis", "#rio-negro"], search: ["la pampa"], match: /\bla pampa\b/ },
  { tag: "#uruguay", name: "Uruguay", near: ["#entre-rios"], search: ["uruguay", "montevideo"], match: /(?:^|[^l ]|[^l] )uruguay\b|montevideo|canelones|\buy\b/ },
  { tag: "#chile", name: "Chile", near: ["#mendoza", "#neuquen"], search: ["chile"], match: /\bchile|puerto montt|curico|puente alto/ },
  { tag: "#paraguay", name: "Paraguay", near: ["#formosa", "#misiones"], search: ["paraguay", "asuncion"], match: /paraguay/ },
  { tag: "#bolivia", name: "Bolivia", near: ["#jujuy", "#salta"], search: ["bolivia"], match: /\bbolivia/ },
  { tag: "#brasil", name: "Brasil", near: ["#misiones"], search: ["brasil"], match: /\bbrasil|sao paulo/ },
  { tag: "#colombia", name: "Colombia", near: ["#venezuela", "#ecuador"], search: ["colombia", "bogota", "medellin", "cali"], match: /colombia|bogota|medellin|\bcali\b|ibague|soacha/ },
  { tag: "#peru", name: "Perú", near: ["#ecuador", "#chile", "#bolivia"], search: ["peru", "lima"], match: /\bperu\b|\blima\b|\blimen/ },
  { tag: "#mexico", name: "México", near: [], search: ["mexico", "cdmx"], match: /mexic|\bcdmx\b|edo ?mex|jalisco|guadalajara|\bgdl\b|tijuana|sinalo|guanajuato|orizaba|michoacan/ },
  { tag: "#venezuela", name: "Venezuela", near: ["#colombia"], search: ["venezuela", "caracas"], match: /venezuela(?!nos)|tachira/ },
  { tag: "#ecuador", name: "Ecuador", near: ["#colombia", "#peru"], search: ["ecuador", "guayaquil", "quito"], match: /ecuador|guayaquil|\bquito\b|ambato/ },
  { tag: "#espana", name: "España", near: [], search: ["espana", "madrid", "barcelona"], match: /\bespana\b|\bmadrid\b|barcelona|\bvigo\b|islas canarias/ },
  { tag: "#otros-paises", name: "Otros países", near: [], search: [], match: /dominican|el ?salvador|managua|panama|portugal|belgica|kenya|\beuropa\b|new zeal/ },
];

/** "Zona norte" a secas es la de Buenos Aires, salvo que el nombre diga otra provincia ("Zona Norte Tucumán"). */
const BARE_ZONES: [RegExp, string][] = [[/zona norte|\bzn\b/, "#gba-norte"], [/zona sur/, "#gba-sur"], [/zona oeste/, "#gba-oeste"]];
const BUENOS_AIRES = new Set(["#caba", "#gba-norte", "#gba-sur", "#gba-oeste", "#gba"]);

function zonesIn(text: string): string[] {
  const found = ZONES.filter((z) => z.match.test(text)).map((z) => z.tag);
  if (found.every((tag) => BUENOS_AIRES.has(tag))) {
    for (const [re, tag] of BARE_ZONES) if (re.test(text) && !found.includes(tag)) found.push(tag);
  }
  // "GBA" o "Buenos Aires" sobra si ya se sabe qué parte
  return found.length > 1 ? found.filter((tag) => tag !== "#gba") : found;
}

/** Temas que se le ponen solos a un grupo, como mucho. */
export const MAX_AUTO_TOPICS = 3;

/** Los temas (hasta tres) y las zonas que dice el nombre de un grupo o, si no, su descripción. */
export function classifyGroup(name: string, description?: string | null): { topics: string[]; zones: string[] } {
  const title = plain(name);
  const about = plain(description ?? "");
  const topics = TOPICS.filter((t) => t.match.test(title)).map((t) => t.tag);
  const fromAbout = TOPICS.filter((t) => !t.nameOnly && !topics.includes(t.tag) && t.match.test(about));
  topics.push(...fromAbout.filter((t) => !t.weak).map((t) => t.tag));
  if (!topics.length) topics.push(...fromAbout.map((t) => t.tag));
  const zones = zonesIn(title);
  return { topics: topics.slice(0, MAX_AUTO_TOPICS), zones: zones.length ? zones : zonesIn(about) };
}

// ---------- Buscador ----------

/** Palabras que nombran varias zonas a la vez. */
const REGIONS: Record<string, string[]> = {
  "noa": ["#salta", "#jujuy", "#tucuman", "#santiago-del-estero", "#catamarca", "#la-rioja"],
  "norte argentino": ["#salta", "#jujuy", "#tucuman", "#santiago-del-estero", "#catamarca", "#la-rioja"],
  "litoral": ["#santa-fe", "#entre-rios", "#corrientes", "#misiones", "#chaco", "#formosa"],
  "nea": ["#corrientes", "#misiones", "#chaco", "#formosa"],
  "cuyo": ["#mendoza", "#san-juan", "#san-luis"],
  "patagonia": ["#neuquen", "#rio-negro", "#chubut", "#santa-cruz", "#tierra-del-fuego", "#la-pampa"],
  "conurbano": ["#gba-norte", "#gba-sur", "#gba-oeste", "#gba"],
  "gba": ["#gba-norte", "#gba-sur", "#gba-oeste", "#gba"],
  "buenos aires": ["#caba", "#gba-norte", "#gba-sur", "#gba-oeste", "#gba", "#la-plata", "#provincia-de-buenos-aires"],
};

const DICTIONARY = new Map<string, string[]>();
for (const { tag, search } of [...ZONES, ...TOPICS]) {
  for (const word of search) DICTIONARY.set(word, [...(DICTIONARY.get(word) ?? []), tag]);
}
for (const [word, tags] of Object.entries(REGIONS)) DICTIONARY.set(word, tags);
const LONGEST = Math.max(...[...DICTIONARY.keys()].map((k) => k.split(" ").length));
const SINGLE_WORDS = [...DICTIONARY.keys()].filter((k) => !k.includes(" "));

/** No dicen nada por sí solas: se saltean si hay otra cosa para buscar. */
const FILLER = new Set(["de", "del", "la", "las", "el", "los", "en", "y", "a", "con", "para", "por", "un", "una", "grupo", "grupos"]);

/** ¿Se pasa de una a la otra con un solo error? (una letra de más, de menos, cambiada o dos dadas vuelta) */
function oneTypo(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return restA.slice(1) === restB || restA === restB.slice(1) || restA.slice(1) === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}

function singular(word: string): string[] {
  return [word, ...(word.endsWith("es") ? [word.slice(0, -2)] : []), ...(word.endsWith("s") ? [word.slice(0, -1)] : []), `${word}s`];
}

function lookup(word: string): string[] | null {
  for (const form of singular(word)) if (DICTIONARY.has(form)) return DICTIONARY.get(form)!;
  return null;
}

export type GroupSearchTerm = {
  /** Lo que se escribió, sin tildes. */
  text: string;
  /** Etiquetas que significan lo mismo. Vacío: se busca solo el texto. */
  tags: string[];
  /** El texto tiene que ser una palabra entera ("arte" no es "parte"). */
  whole: boolean;
  /** Zonas vecinas, que van después. */
  near: string[];
};

/** Separa lo que alguien escribió en términos. Un grupo tiene que cumplir todos. */
export function parseGroupSearch(query: string): { terms: GroupSearchTerm[]; nearOf: string | null } {
  const words = plain(query).split(/[\s,]+/).filter(Boolean);
  const terms: GroupSearchTerm[] = [];
  const add = (text: string, tags: string[], whole: boolean) => {
    const zone = tags.length === 1 ? ZONES.find((z) => z.tag === tags[0]) : undefined;
    terms.push({ text, tags, whole, near: zone?.near ?? [] });
  };
  for (let i = 0; i < words.length;) {
    let used = 0;
    for (let n = Math.min(LONGEST, words.length - i); n > 1 && !used; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const tags = DICTIONARY.get(phrase);
      if (tags) { add(phrase, tags, true); used = n; }
    }
    if (used) { i += used; continue; }
    const word = words[i++];
    const exact = lookup(word);
    if (exact) { add(word, exact, true); continue; }
    if (FILLER.has(word)) continue;
    // A medio escribir ("depor") o con un error ("futbool")
    const starts = word.length >= 4 ? SINGLE_WORDS.filter((k) => k.startsWith(word)) : [];
    const typos = !starts.length && word.length >= 5 ? SINGLE_WORDS.filter((k) => k.length >= 5 && k[0] === word[0] && oneTypo(word, k)) : [];
    add(word, [...new Set([...starts, ...typos].flatMap((k) => DICTIONARY.get(k)!))], false);
  }
  // Solo palabras de relleno ("grupos de"): se buscan tal cual
  if (!terms.length && words.length) terms.push({ text: words.join(" "), tags: [], whole: false, near: [] });
  const zones = terms.filter((t) => t.near.length);
  const nearOf = zones.length === 1 ? ZONES.find((z) => z.tag === zones[0].tags[0])!.name : null;
  // Con dos zonas en la búsqueda no se suman vecinas: ya se pidió algo puntual
  if (!nearOf) for (const t of terms) t.near = [];
  return { terms, nearOf };
}

/** Etiquetas de estas reglas que no están en la lista de groupTags.ts (no debería haber ninguna). Para las pruebas. */
export const unknownTopicTags = (known: (tag: string) => boolean) =>
  [...TOPICS.map((t) => t.tag), ...ZONES.flatMap((z) => [z.tag, ...z.near]), ...Object.values(REGIONS).flat()].filter((tag) => !known(tag));
