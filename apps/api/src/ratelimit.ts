import { HTTPException } from "hono/http-exception";
import { hit } from "./shared.js";

/**
 * Límites por persona para las acciones de la app. Frenan el abuso (mandar mensajes a cientos de personas,
 * llenar el disco con fotos, inundar a moderación con reportes) sin molestar a quien usa la app normalmente.
 * El login y el registro tienen su propio límite por IP (ver auth.ts).
 *
 * Se guardan en memoria. Con varios procesos del API, los cuenta el proceso principal para todos (ver shared.ts).
 */
type Rule = { max: number; windowMs: number; message: string };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const LIMITS = {
  nearby: { max: 60, windowMs: MIN, message: "Hiciste muchas búsquedas. Probá de nuevo en un momento." },
  /** Buscar gente para invitar a un grupo */
  inviteSearch: { max: 60, windowMs: MIN, message: "Hiciste muchas búsquedas. Probá de nuevo en un momento." },
  /** Buscar por nombre entre los integrantes de un grupo */
  groupMemberSearch: { max: 60, windowMs: MIN, message: "Hiciste muchas búsquedas. Probá de nuevo en un momento." },
  groupMentionSearch: { max: 90, windowMs: MIN, message: "Probá de nuevo en un momento." },
  socket: { max: 30, windowMs: MIN, message: "Demasiados intentos de conexión." },
  /** Mensajes privados de texto */
  dm: { max: 40, windowMs: MIN, message: "Vas muy rápido. Esperá un momento y seguí." },
  /** Charlas nuevas con alguien con quien nunca hablaste (el spam masivo empieza así) */
  newChat: { max: 30, windowMs: HOUR, message: "Abriste muchas charlas nuevas. Probá de nuevo en un rato." },
  /** Fotos por mensaje privado */
  dmPhoto: { max: 30, windowMs: HOUR, message: "Mandaste muchas fotos. Probá de nuevo en un rato." },
  /** Fotos y videos al perfil o al álbum (el álbum admite 40, así que se pueden subir todas de una) */
  upload: { max: 60, windowMs: HOUR, message: "Subiste muchas fotos. Probá de nuevo en un rato." },
  /** Guardar audios de grupos (cada uno se arma como video en el momento) */
  audioSave: { max: 20, windowMs: HOUR, message: "Guardaste muchos audios. Probá de nuevo en un rato." },
  /** Abrir Historias o pedir más. Lo que se repite solo mientras se revisa una foto va aparte (GET /stories/mine) */
  stories: { max: 60, windowMs: MIN, message: "Actualizaste muchas veces. Probá de nuevo en un momento." },
  /** Historias: además hay un cupo de 10 vigentes por persona (ver routes/stories.ts) */
  storyUpload: { max: 20, windowMs: HOUR, message: "Subiste muchas historias. Probá de nuevo en un rato." },
  /** Reaccionar a historias (cambiar o sacar la reacción también cuenta) */
  storyReaction: { max: 120, windowMs: HOUR, message: "Reaccionaste a muchas historias. Probá de nuevo en un rato." },
  /** Reportes */
  report: { max: 15, windowMs: HOUR, message: "Mandaste muchos reportes. Si es urgente, esperá un rato y volvé a intentar." },
  /** Reportes por día: frena a quien reporta sin parar, hora tras hora (ver reportSpam.ts) */
  reportDay: { max: 40, windowMs: DAY, message: "Mandaste muchos reportes hoy. Si alguien te molesta, bloqueá a esa persona y volvé a intentar más tarde." },
  /** Toques a cualquier persona (a una misma ya hay un límite de uno cada 12 horas) */
  toque: { max: 40, windowMs: HOUR, message: "Mandaste muchos toques. Probá de nuevo en un rato." },
  /** Votos en encuestas de grupos (cambiar de opción cuenta como otro voto) */
  // Marcar un grupo como leído: la web lo manda como mucho cada pocos segundos por grupo
  groupRead: { max: 120, windowMs: MIN, message: "Probá de nuevo en un momento." },
  pollVote: { max: 120, windowMs: HOUR, message: "Cambiaste muchas veces tu voto. Probá de nuevo en un rato." },
  /** Aceptar o rechazar solicitudes en lote (cada pedido resuelve hasta 200) */
  bulkRequests: { max: 60, windowMs: HOUR, message: "Resolviste muchas solicitudes de una. Probá de nuevo en un rato." },
  /** "Esta foto debería estar tapada" (uno por persona y foto; ver explicitFlag) */
  explicitFlag: { max: 30, windowMs: HOUR, message: "Avisaste de muchas fotos. Probá de nuevo en un rato." },
  /** Chequear un link antes de abrirlo (se hace al tocarlo, no al leer el chat) */
  linkCheck: { max: 60, windowMs: MIN, message: "Probá de nuevo en un momento." },
  /** Votos de los Wrapped (uno por categoría; el límite frena scripts) */
  wrappedVote: { max: 30, windowMs: MIN, message: "Votaste muy rápido. Probá de nuevo en un momento." },
  /** Buzón de sugerencias */
  suggestion: { max: 5, windowMs: DAY, message: "Ya mandaste varias sugerencias hoy. ¡Gracias! Mañana podés seguir." },
  /** Pedidos de revisión de una suspensión (igual hay uno por suspensión y una sola ampliación) */
  appeal: { max: 5, windowMs: HOUR, message: "Probá de nuevo en un rato." },
} satisfies Record<string, Rule>;

/** Cuenta una acción y corta con 429 si la persona pasó el límite. Con varios procesos, cuenta en todos juntos. */
export async function limit(userId: string, action: keyof typeof LIMITS) {
  const rule = LIMITS[action];
  if (!(await hit(`${action}:${userId}`, rule.max, rule.windowMs))) {
    throw new HTTPException(429, { message: rule.message });
  }
}
