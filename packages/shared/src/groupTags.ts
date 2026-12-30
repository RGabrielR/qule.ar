import { BODY_TYPES, LOOKING_FOR, POSITIONS, RELATIONSHIP, TRIBES } from "./peopleFilters.js";

function hashtags(options: readonly string[]) {
  return options.map((option) => `#${option.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll(" ", "-")}`);
}

/** De qué va el grupo. Se puede elegir a mano; si no, lo propone `classifyGroup` (groupTopics.ts). */
export const GROUP_TOPIC_SECTIONS = [
  { label: "Intereses", tags: [
    "#deporte", "#futbol", "#juegos", "#cine-y-series", "#lectura", "#musica-y-arte", "#furros", "#politica",
    "#trabajo-y-estudio", "#salidas", "#pool-party", "#pareja-y-citas",
  ] },
  { label: "Morbo", tags: ["#cruising-y-saunas", "#pajas", "#orgias-y-trios", "#dotados", "#sexting", "#porno", "#fetiches", "#nudismo"] },
  { label: "Comunidades", tags: ["#osos-y-cuerpos", "#trans-y-no-binaries", "#bi-y-curiosos", "#por-edad"] },
];

/** De dónde es el grupo. Cada provincia va por separado. */
export const GROUP_ZONE_SECTIONS = [
  { label: "Buenos Aires", tags: ["#caba", "#gba-norte", "#gba-sur", "#gba-oeste", "#gba", "#la-plata", "#provincia-de-buenos-aires"] },
  { label: "Centro y Litoral", tags: ["#cordoba", "#santa-fe", "#entre-rios", "#corrientes", "#misiones", "#chaco", "#formosa"] },
  { label: "Norte", tags: ["#salta", "#jujuy", "#tucuman", "#santiago-del-estero", "#catamarca", "#la-rioja"] },
  { label: "Cuyo", tags: ["#mendoza", "#san-juan", "#san-luis"] },
  { label: "Patagonia", tags: ["#neuquen", "#rio-negro", "#chubut", "#santa-cruz", "#tierra-del-fuego", "#la-pampa"] },
  { label: "Otros países", tags: [
    "#uruguay", "#chile", "#paraguay", "#bolivia", "#brasil", "#colombia", "#peru", "#mexico", "#venezuela", "#ecuador", "#espana", "#otros-paises",
  ] },
];

export const GROUP_TOPIC_TAGS = new Set(GROUP_TOPIC_SECTIONS.flatMap(({ tags }) => tags));
export const GROUP_ZONE_TAGS = new Set(GROUP_ZONE_SECTIONS.flatMap(({ tags }) => tags));

const PEOPLE_SECTIONS = [
  { label: "Contextura", tags: hashtags(BODY_TYPES) },
  { label: "Rol", tags: hashtags(POSITIONS) },
  { label: "Tribus", tags: hashtags(TRIBES) },
  { label: "Busca", tags: hashtags(LOOKING_FOR) },
  { label: "Relación", tags: hashtags(RELATIONSHIP) },
  { label: "Lugar", tags: ["#tiene-lugar", "#no-tiene-lugar"] },
  { label: "Otros filtros de Gente", tags: ["#edad", "#altura", "#peso", "#en-linea", "#favoritos", "#con-foto"] },
];

/** Los tres bloques de etiquetas, en el orden en que se muestran. */
export const GROUP_TAG_BLOCKS = [
  { title: "De qué va", sections: GROUP_TOPIC_SECTIONS },
  { title: "De dónde es", sections: GROUP_ZONE_SECTIONS },
  { title: "Quiénes están", sections: PEOPLE_SECTIONS },
];
export const GROUP_TAG_SECTIONS = GROUP_TAG_BLOCKS.flatMap(({ sections }) => sections);

const allowedTags = new Set(GROUP_TAG_SECTIONS.flatMap(({ tags }) => tags));
export const GROUP_TAG_COUNT = allowedTags.size;
export const isGroupTag = (tag: string) => allowedTags.has(tag);

export function groupTagsFromQuery(value: string | null | undefined): string[] {
  return [...new Set((value ?? "").slice(0, 2048).split(",").filter(isGroupTag))].sort();
}
