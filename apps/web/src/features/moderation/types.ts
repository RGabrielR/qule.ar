import type { Author } from "../../api";

export type ReportedGroup = {
  // id null: el grupo ya se purgó (pasaron los 90 días); queda el nombre que tenía al reportarlo
  id: string | null;
  name: string;
  description: string | null;
  memberCount: number;
  removedAt: string | null;
  autoHidden: boolean;
};

export type Report = {
  id: string;
  /** Sobre qué es: "g:<grupo>", "u:<persona>" o "r:<reporte>" si la cuenta se borró. Los del mismo tema se agrupan. */
  subject: string;
  /** Cuántas personas distintas reportaron ese tema (entre los reportes de la lista). No suma a quienes no cuentan. */
  subjectReporters: number;
  /** Lo mandó una cuenta cuyos reportes moderación hizo que no cuenten (ver ReportSpamAlerts). */
  reporterMuted: boolean;
  reason: string;
  details: string | null;
  /** Reporte de una persona: copia del texto reportado (por ejemplo, el de su "para ya"). */
  profileText: string | null;
  status: "open" | "dismissed" | "actioned";
  urgent: boolean;
  automatic: boolean;
  targetAutoHidden: boolean;
  /** Varias personas la reportaron por lo mismo: si nadie lo revisa, se suspende sola en esta fecha. */
  targetAutoSuspendAt: string | null;
  resolution: string | null;
  createdAt: string;
  messageId: string | null;
  messageKind: "group" | "dm" | "story" | null;
  message: { body: string | null; photo: boolean; deleted: boolean; hidden?: boolean; audio?: boolean; audioEvidence?: boolean } | null;
  reporter: Author | null;
  /** Quién reportó solo lo ve la administración general */
  reporterHidden: boolean;
  // Reporte de una persona (id null: la cuenta se borró) o de un grupo (target null y group con datos)
  target: (Omit<Author, "id"> & { id: string | null }) | null;
  group: ReportedGroup | null;
  evidenceFiles: number;
  photoVerification: boolean;
  photoEvidence: boolean;
  /** La captura que adjuntó quien reportó. "sin permiso": está, pero hace falta el permiso Verificar fotos. */
  capture?: "ver" | "sin permiso" | null;
  /** Fotos que se pueden mirar pixeladas (0 en los reportes por menores, que no se muestran) */
  photos: number;
  targetSuspendedAt: string | null;
  targetSuspendedUntil?: string | null;
  targetReportCount: number;
};

/** El historial de una cuenta para la mesa de moderación (GET /admin/users/:id/history). */
export type AccountHistory = {
  createdAt: string;
  suspendedAt: string | null;
  suspendReason: string | null;
  /** Todos los reportes sobre la cuenta, también los que no vinieron en `reports` */
  reportCount: number;
  /** Sin quién reportó */
  reports: {
    id: string;
    reason: string;
    details: string | null;
    status: "open" | "dismissed" | "actioned";
    resolution: string | null;
    messageKind: "group" | "dm" | "story" | null;
    automatic: boolean;
    createdAt: string;
    resolvedAt: string | null;
  }[];
  /** Los reportes que hizo esta cuenta; mutedAt: desde cuándo no cuentan */
  reportsMade: { total: number; dismissed: number; mutedAt: string | null };
  /** Lo que hizo moderación sobre la cuenta o sobre uno de sus reportes (reportId). actor null: solo lo ve la administración general */
  actions: { id: string; action: string; details: string | null; reportId: string | null; actor: string | null; createdAt: string }[];
  /** Pedidos de revisión. body, extra y response: solo con el permiso Revisiones */
  appeals: {
    id: string;
    status: "open" | "upheld" | "lifted";
    suspendReason: string | null;
    suspendedAt: string;
    createdAt: string;
    reviewedAt: string | null;
    body: string | null;
    extra: string | null;
    response: string | null;
  }[];
  /** Hay más reportes o acciones que los que vinieron */
  more: boolean;
};
