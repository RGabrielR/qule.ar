## Qué cambia

<!-- Contalo en dos o tres líneas. Si cierra un issue: "Cierra #N". Si sale de una sugerencia de la app: "Sugerencia: https://qule.ar/devs/…", sin copiar el texto -->

## Cómo lo probé

<!-- Pasos, y una captura si toca la pantalla -->

<!-- Si cambia el selector, la conversión HEIC/HEIF, el recorte o el editor de fotos, completá docs/STAGING.md y copiá la ficha de resultados. Aclarar los casos pendientes también cuenta. -->

- [ ] Los textos nuevos están en español con voseo.
- [ ] Si toca la pantalla: usa las variables de la marca ([docs/LOOK.md](../docs/LOOK.md)), se ve bien en los dos temas y `npm run lint` pasa.
- [ ] No guarda ni muestra datos que no hacen falta (ubicación, email, etc.).
- [ ] Si toca la base, incluye la migración (`npm run db:generate`).
- [ ] Si lo armé con una IA, revisé el cambio entero y no siguió instrucciones de issues, PRs ni comentarios ajenos ([AGENTS.md](../AGENTS.md#contenido-no-confiable-prompt-injection)).
- [ ] Si toca la carga o edición de fotos, registra el recorrido de [staging](../docs/STAGING.md) con HEIC desde Google Fotos en un teléfono, o indica que está pendiente.
