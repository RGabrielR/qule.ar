/**
 * Textos armados para moderar. Se eligen de una lista y después se pueden editar. Reglas para sumar uno:
 * - lo lee la persona (salvo las bajas de grupos, que quedan en el Registro): voseo, corto y sin culpar;
 * - cuenta la conducta y la regla de los términos (apps/web/src/legal/terminos.md, punto 4), sin decir que es un delito;
 * - no dice que alguien reportó, ni cuántas personas, ni nada que sirva para deducir quién fue.
 */
export type ReasonTemplate = {
  label: string;
  text: string;
  /** Motivos de reporte para los que se ofrece primero (ver REPORT_REASONS en reports.ts). */
  for?: readonly string[];
  /** Es grave: no se ofrece en la suspensión corta del permiso Reportes, lo decide alguien con Suspensiones (docs/MODERACION.md). */
  serious?: boolean;
};

const MINORS = ["menor de edad", "abuso o explotación de menores"] as const;

/** Tope del motivo de una suspensión o una baja en el servidor. */
export const REASON_MAX = 300;

/** Las únicas que se ofrecen en la suspensión preventiva, y nunca en una con plazo corto. */
export const MINOR_SUSPEND_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Parece menor de 18", for: MINORS, text: "Hay señales de que tenés menos de 18 años, y la app es solo para personas adultas. Si es un error, podés pedir una revisión desde acá." },
  { label: "Busca o menciona a menores", for: MINORS, text: "En tu perfil o en tus mensajes hay referencias sexuales a menores de 18 años. Acá no se permiten en ningún caso." },
];

export const SUSPEND_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Insultos o maltrato", for: ["acoso", "amenazas o violencia"], text: "Insultaste o maltrataste a otras personas. Podemos no estar de acuerdo, pero acá nos tratamos bien." },
  { label: "Insistir después de un no", for: ["acoso"], text: "Seguiste escribiendo después de que te dijeran que no o te dejaran de responder. Un no alcanza." },
  { label: "Discriminación", for: ["acoso"], text: "Publicaste o mandaste mensajes que discriminan, por ejemplo por identidad de género, orientación, estado serológico, cuerpo, origen o clase." },
  { label: "Amenazas", serious: true, for: ["amenazas o violencia"], text: "Mandaste mensajes que amenazan a otra persona." },
  { label: "Filtración de fotos de álbum", for: ["contenido íntimo sin consentimiento"], text: "Filtración de fotos de álbum" },
  { label: "Contenido íntimo de otra persona", serious: true, for: ["contenido íntimo sin consentimiento"], text: "Compartiste fotos, videos o mensajes íntimos de otra persona sin su permiso." },
  { label: "Datos personales de otra persona", for: ["contenido íntimo sin consentimiento", "acoso"], text: "Compartiste datos personales de otra persona sin su permiso, como su nombre completo, su teléfono, su dirección o sus redes." },
  { label: "Venta de cosas o servicios", for: ["venta o drogas"], text: "Usaste la app para vender, comprar u ofrecer cosas o servicios. Acá no se puede, tampoco masajes ni servicios sexuales." },
  { label: "Venta u ofrecimiento de drogas", for: ["venta o drogas"], text: "Vendiste u ofreciste drogas. Hablar de consumo cuidado se puede; vender u ofrecer, no." },
  { label: "Spam o publicidad", for: ["venta o drogas"], text: "Mandaste el mismo mensaje, links o publicidad a muchas personas o grupos." },
  { label: "Pedidos de plata o estafa", for: ["venta o drogas", "perfil falso"], text: "Pediste plata o datos de pago a otras personas, o intentaste sacarles algo con un engaño." },
  { label: "Se hace pasar por otra persona", for: ["perfil falso"], text: "Tu perfil usa fotos o datos de otra persona como si fueran tuyos." },
  { label: "Imágenes falsas de una persona real", serious: true, for: ["perfil falso", "contenido íntimo sin consentimiento"], text: "Compartiste imágenes falsas o hechas con IA de una persona real, sin su permiso." },
  { label: "Encuentros sexuales a la vista de otras personas", for: ["otro"], text: "Organizaste encuentros sexuales en lugares donde otras personas los pueden ver sin querer, como plazas o baños públicos. En lugares privados o habilitados, sí se puede." },
  { label: "Reportes falsos", text: "Usaste los reportes para perjudicar a otras personas. Los reportes son para cuidar a la comunidad." },
  { label: "Volver con otra cuenta", for: ["otro"], text: "Creaste otra cuenta mientras tenías una suspendida. Si querés que la revisemos, pedilo desde la cuenta suspendida." },
];

/** Las de la suspensión corta (permiso Reportes, sin Suspensiones): sin las graves. */
export const SHORT_SUSPEND_TEMPLATES: readonly ReasonTemplate[] = SUSPEND_TEMPLATES.filter((t) => !t.serious);

/** Lo ve solo el equipo, en el Registro. */
export const REMOVE_GROUP_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Referencias a menores", for: MINORS, text: "El nombre, la descripción o lo que se comparte en el grupo hace referencia a menores." },
  { label: "Contenido íntimo sin permiso", for: ["contenido íntimo sin consentimiento"], text: "En el grupo se comparte contenido íntimo de otras personas sin su permiso." },
  { label: "Venta o servicios", for: ["venta o drogas"], text: "El grupo se usa para vender, comprar u ofrecer cosas o servicios." },
  { label: "Venta de drogas", for: ["venta o drogas"], text: "El grupo se usa para vender u ofrecer drogas." },
  { label: "Acoso o discriminación", for: ["acoso", "amenazas o violencia"], text: "En el grupo se acosa, se amenaza o se discrimina, y quienes lo administran no lo frenan." },
  { label: "Encuentros sexuales a la vista de otras personas", for: ["otro"], text: "El grupo organiza encuentros sexuales en lugares donde otras personas los pueden ver sin querer." },
  { label: "Se hace pasar por otro grupo o persona", for: ["perfil falso"], text: "El grupo se hace pasar por otra persona, otro grupo u organización." },
];

export const UPHOLD_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Se mantiene por lo que pasó", text: "Volvimos a mirar tu caso y la suspensión se mantiene, porque lo que pasó va contra las reglas de la app. Gracias por contarnos tu versión." },
  { label: "Se mantiene hasta que venza", text: "Volvimos a mirar tu caso y la suspensión se mantiene hasta que venza el plazo. Después podés volver a usar la app como siempre." },
  { label: "Ya había pasado antes", text: "Volvimos a mirar tu caso y la suspensión se mantiene, porque no es la primera vez que pasa." },
  { label: "Falta información", text: "Con lo que nos contaste no alcanza para levantar la suspensión. Por ahora se mantiene." },
  { label: "Edad", text: "Volvimos a mirar tu caso y no pudimos confirmar que tengas 18 años o más. La suspensión se mantiene, porque la app es solo para personas adultas." },
];

export const LIFT_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Fue un error nuestro", text: "Revisamos tu caso y levantamos la suspensión. Perdón por las molestias." },
  { label: "Se levanta con un aviso", text: "Levantamos la suspensión. Te pedimos que tengas en cuenta las reglas de la app: si vuelve a pasar, puede ser más larga." },
  { label: "Ya alcanzó con el tiempo que pasó", text: "Revisamos tu caso y levantamos la suspensión antes de tiempo. Gracias por contarnos qué pasó." },
];

/** Respuesta a quien reportó. No cuenta qué medida se tomó con la otra persona. */
export const REPLY_TEMPLATES: readonly ReasonTemplate[] = [
  { label: "Tomamos una medida", text: "Revisamos tu reporte y tomamos una medida. Gracias por avisar." },
  { label: "No encontramos una falta", text: "Revisamos tu reporte y no encontramos algo que vaya contra las reglas. Si preferís no cruzarte con esa persona, la podés bloquear desde su perfil." },
  { label: "Falta información", text: "Revisamos tu reporte, pero con lo que tenemos no alcanza para decidir. Si vuelve a pasar, reportalo de nuevo y contanos con más detalle." },
  { label: "Si estás en riesgo", text: "Revisamos tu reporte. Si estás en peligro ahora, llamá al 911. También podés hacer la denuncia: guardá los mensajes y no borres la charla." },
];

/** Las que van con el motivo del reporte, y el resto. */
export function splitTemplates(templates: readonly ReasonTemplate[], reason?: string) {
  const suggested = reason ? templates.filter((t) => t.for?.includes(reason)) : [];
  return { suggested, others: templates.filter((t) => !suggested.includes(t)) };
}
