import type { ReactNode } from "react";
import { BackIcon } from "../../components/Icons";
import { useSectionBack } from "../../useSectionBack";
import { usePageTransition } from "../navigation/pageTransition";

/** El marco de las pantallas para devs. */
export function DevPage({ title, parent, children }: { title: string; parent: string; children: ReactNode }) {
  const enter = usePageTransition();
  const goBack = useSectionBack(parent);
  return (
    <div className="page">
      <header className="topbar topbar--thread">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver"><BackIcon /></button>
        <h1 className="topbar__title topbar__title--sm">{title}</h1>
      </header>
      <div className={`page__body ${enter}`}>{children}</div>
    </div>
  );
}
