import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { cleanUpdateUrl } from "./appVersion";
import "./fonts.css";
import "virtual:brand.css";
import "./styles.css";

if (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) {
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport) viewport.content += ", maximum-scale=1, user-scalable=no";
  // WebKit también expone el gesto de pinza como un evento cancelable.
  document.addEventListener("gesturestart", event => event.preventDefault(), { passive: false });
}

cleanUpdateUrl();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

// Avisos y app guardada en el dispositivo (ver public/sw.js). En desarrollo no guarda nada
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
