import type { ReactNode } from "react";

/**
 * "Cómo funciona": la explicación larga de una opción, plegada para que no tape el formulario (discusión #517).
 * Lo que dice quién puede ver tus cosas no va acá: queda siempre a la vista.
 */
export function HowItWorks({ children }: { children: ReactNode }) {
  return (
    <details className="how small">
      <summary>Cómo funciona</summary>
      <div className="how__body muted">{children}</div>
    </details>
  );
}
