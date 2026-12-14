# El tablero

Los issues, los PRs y las ideas de qule.ar están en un tablero público de GitHub Projects, estilo Kanban: no hay sprints, cada tarea avanza de columna en columna.

## Las columnas

| Columna | Qué quiere decir |
|---|---|
| **Propuesta** | Recién abierto. Falta charlarlo y definir bien qué se hace. Todo issue nuevo entra acá. |
| **Por hacer** | Acordado y listo para que alguien lo tome. |
| **En curso** | Alguien lo está haciendo. |
| **Listo para deploy** | El cambio está en `main` pero todavía no en qule.ar. Pasa solo cuando el issue se cierra como hecho (por ejemplo, al mergear el PR que dice `Closes #…`). |
| **Agregado** | Ya está en qule.ar. Lo mueve el equipo después de cada deploy. |
| **Reabierto** | Se cerró pero volvió a fallar o quedó algo pendiente. Pasa solo cuando se reabre el issue. |

Las ideas siguen arrancando en [Discusiones](https://github.com/RGabrielR/qule.ar/discussions). Cuando una idea se acuerda, se abre un issue (se puede hacer desde la discusión, con "Create issue from discussion") y entra al tablero como **Propuesta**.

## Épicas

Cada tarjeta tiene una **Épica**, el tema grande al que pertenece: Grupos, Chat y mensajes, Gente y perfiles, Fotos y privacidad, Moderación y seguridad, Diseño y compu, Base técnica, y Comunidad y forma de trabajo. En el tablero se puede filtrar o agrupar por épica. A las tarjetas nuevas la épica se la pone el equipo.

## PRs y discusiones

- **PRs:** cada PR abierto entra solo en **En curso**. Cuando se mergea, pasa solo a **Listo para deploy**. Los PRs se revisan una vez por hora, así que la tarjeta puede tardar hasta una hora en moverse. Para no esperar, en Actions → Tablero → Run workflow. Los PRs de tanda (rama `tanda-…` o `despliegue-…`) no tienen tarjeta propia: al mergear la tanda, GitHub da por mergeados los PRs que junta, y cada uno pasa a **Listo para deploy**.
- **Discusiones:** GitHub no deja meter discusiones en un tablero. Las ideas abiertas están como notas en **Propuesta**, con el link a su discusión. Cuando una idea se vuelve issue o PR, se borra su nota.

## Cómo se mueve un issue

Comentando en el issue, en la primera línea:

```
/estado en curso
```

Sirve cualquier columna: `/estado por hacer`, `/estado listo para deploy`, etc. No importan las mayúsculas ni las tildes. Si se movió, el comentario recibe un 👍; si no, la app responde por qué.

| Quién | Qué puede hacer |
|---|---|
| El equipo (hoy, Gabriel y Axel) | Mover cualquier issue a cualquier columna, también desde el tablero. |
| Quien abrió el issue | Mover el suyo de a un paso, a la columna de al lado. A **Agregado** lo pasa el equipo. |
| Cualquier otra persona | Comentar. No puede mover issues ajenos. |

## Cómo está armado

Lo hace la Action [`.github/workflows/tablero.yml`](../.github/workflows/tablero.yml). El equipo está en la lista `EQUIPO` de ese archivo. El tablero se toca con un token guardado en el secreto `TABLERO_TOKEN`, y su número va en la variable `TABLERO_PROYECTO` del repo.
