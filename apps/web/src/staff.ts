import type { StaffAccess } from "./api";

/** Los permisos chicos del equipo, con lo que permite cada uno. */
export const PERMISSION_LABELS: { id: Exclude<StaffAccess, "owner">; label: string; hint: string }[] = [
  { id: "reports", label: "Reportes", hint: "Revisar reportes, descartarlos y borrar el mensaje reportado. Suspender hasta 3 días ante un reporte abierto y, si involucra a menores, de forma preventiva" },
  { id: "sanctions", label: "Suspensiones", hint: "Suspender y reactivar cuentas" },
  { id: "photoVerification", label: "Verificar fotos", hint: "Comparar capturas con fotos privadas vinculadas a un reporte. También requiere el permiso Reportes" },
  { id: "appeals", label: "Revisiones", hint: "Responder pedidos de revisión de suspensiones" },
  { id: "suggestions", label: "Sugerencias", hint: "Publicar en GitHub, pasar a devs o descartar lo que llega al buzón. Leerlo, lo puede todo el equipo de moderación" },
  { id: "dev", label: "Devs", hint: "Tomar las sugerencias que pasó el equipo, desde la app o con un agente de IA. No entra a Moderación" },
];

export function toggleStaffPermission<T extends string>(permissions: T[], permission: T): T[] {
  if (!permissions.includes(permission)) return [...permissions, permission];
  return permissions.filter((existing) =>
    existing !== permission && (permission !== "reports" || existing !== "photoVerification"));
}
