import { REPORT_RESPONSE_EVENT } from "@mortero/shared/realtime";
import { reasonLabel } from "@mortero/shared/reports";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { usePageTransition } from "../features/navigation/pageTransition";
import { useReturnScroll } from "../features/navigation/viewMemory";
import { UserName } from "../components/UserName";
import { useSectionBack } from "../useSectionBack";
import { api, getSocket } from "../api";
import { BackIcon } from "../components/Icons";
import { SkeletonRows } from "../components/Skeleton";

type ReportSummary = {
  id: string;
  reason: string;
  targetName: string | null;
  createdAt: string;
  respondedAt: string | null;
  open: boolean;
};

type ReportThread = ReportSummary & { details: string | null; response: string | null; hasCapture: boolean };

const date = (value: string) => new Date(value).toLocaleDateString("es-AR", { dateStyle: "medium" });
const dateTime = (value: string) => new Date(value).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
const status = (report: ReportSummary) => report.open ? "En revisión" : "Cerrado";

function useReportData<T>(path: string, id?: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let controller: AbortController;
    function load() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      void api<T>(path, { signal: current.signal }).then((result) => {
        if (current.signal.aborted) return;
        setData(result);
        setError("");
      }).catch((err: Error) => {
        if (!current.signal.aborted) setError(err.message);
      });
    }
    function onResponse({ reportId }: { reportId: string }) {
      if (!id || reportId === id) load();
    }
    load();
    const socket = getSocket();
    socket.on(REPORT_RESPONSE_EVENT, onResponse);
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      socket.off(REPORT_RESPONSE_EVENT, onResponse);
      window.removeEventListener("focus", load);
    };
  }, [path, id]);

  return { data, error };
}

export function MyReports() {
  const { data: reports, error } = useReportData<ReportSummary[]>("/me/reportes");
  const goBack = useSectionBack("/yo/configuracion");
  const enter = usePageTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  useReturnScroll(pageRef);

  return (
    <div className="page" ref={pageRef}>
      <header className="topbar topbar--thread">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Configuración"><BackIcon /></button>
        <h1 className="topbar__title topbar__title--sm">Mis reportes</h1>
      </header>
      <div className={`page__body ${enter}`}>
      {error ? <p className="notice notice--error" role="alert">No pudimos cargar tus reportes.</p>
        : !reports ? <SkeletonRows count={4} />
        : reports.length === 0 ? <p className="empty muted">Todavía no enviaste reportes.</p>
        : (
          <ul className="inbox reports-inbox">
            {reports.map((report) => (
              <li key={report.id}>
                <Link to={`/yo/reportes/${encodeURIComponent(report.id)}`} className="inbox__item">
                  <div className="inbox__text">
                    <div className="inbox__top">
                      <strong>{report.targetName == null ? reasonLabel(report.reason) : <UserName name={report.targetName} />}</strong>
                      <time dateTime={report.respondedAt ?? report.createdAt}>{date(report.respondedAt ?? report.createdAt)}</time>
                    </div>
                    <p className="inbox__preview">
                      {report.targetName && `${reasonLabel(report.reason)} · `}{report.respondedAt ? "Respuesta de Moderación" : status(report)}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function MyReport() {
  const { id = "" } = useParams();
  return <ReportConversation key={id} id={id} />;
}

function ReportConversation({ id }: { id: string }) {
  const { data: report, error } = useReportData<ReportThread>(`/me/reportes/${encodeURIComponent(id)}`, id);
  const goBack = useSectionBack("/yo/reportes");
  const enter = usePageTransition();

  return (
    <div className="page">
      <header className="topbar topbar--thread">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Mis reportes"><BackIcon /></button>
        <h1 className="topbar__title topbar__title--sm">{report?.targetName == null ? "Reporte" : <UserName name={report.targetName} />}</h1>
      </header>
      <div className={`page__body ${enter}`}>
      {error ? <p className="notice notice--error" role="alert">{error}</p>
        : !report ? <p className="empty muted" role="status">Cargando…</p>
        : (
          <div className="chat__list--dm" role="log" aria-label="Conversación del reporte">
            <div className="bubble bubble--mine">
              <strong>Tu reporte</strong>
              <p>Motivo: {reasonLabel(report.reason)}</p>
              {report.details && <p>{report.details}</p>}
              {report.hasCapture && <p>Adjuntaste una captura.</p>}
              <time dateTime={report.createdAt}>{dateTime(report.createdAt)}</time>
            </div>
            {report.response && report.respondedAt ? (
              <div className="bubble">
                <strong>Moderación</strong>
                <p>{report.response}</p>
                <time dateTime={report.respondedAt}>{dateTime(report.respondedAt)}</time>
              </div>
            ) : <p className="seen">{report.open ? status(report) : "Moderación ya cerró este reporte. Por privacidad, no contamos qué se decidió."}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
