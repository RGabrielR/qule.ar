# Checklist de staging

Probá la versión integrada que se propone desplegar, con una cuenta y fotos de prueba. `npm run check` y una prueba aislada del conversor no reemplazan el recorrido en el teléfono.

## Cómo saber que es staging

El ícono, la pestaña y el encabezado dicen "staging" (ver [LOOK.md](LOOK.md#staging)). Si ya la tenías instalada de antes:

- **iPhone:** borrá el ícono y volvé a agregarla desde Safari. iOS no lo cambia solo.
- **Android:** Chrome lo actualiza por su cuenta, pero puede tardar unos días. Para verlo ya, desinstalala y volvé a instalarla.

Al reinstalarla puede que tengas que volver a entrar y a permitir los avisos.

## Fotos: selector, preparación, recorte y subida

Repetí esta checklist cuando cambie el selector de fotos, la conversión HEIC/HEIF, el recortador o su integración con el editor de perfil. Antecedentes: [issue #83](https://github.com/RGabrielR/qule.ar/issues/83) y [PR #84](https://github.com/RGabrielR/qule.ar/pull/84).

Hacé el recorrido completo en **Fotos del perfil** y en **Álbum privado**, desde el mismo teléfono y por la URL HTTPS de staging (por ejemplo, el túnel de prueba):

- [ ] Elegí una HEIC/HEIF real desde el selector nativo de **Google Fotos**, usando el archivo original. Si viene de la nube, probá también ese origen. Adjuntar una HEIC local desde la compu no cubre este caso.
- [ ] Mientras se lee y convierte, aparece «Preparando foto…» con un indicador en la grilla correspondiente. El recortador abre recién cuando la imagen está lista y se ve correctamente.
- [ ] Mové la imagen, ajustá el zoom, confirmá el recorte y subila. Recargá y abrí la foto para comprobar que quedó guardada con el recorte elegido.
- [ ] En **Álbum privado**, subí una foto vertical 9:16 y una apaisada sin tocar el zoom: se ven enteras antes de subirlas y al abrirlas en el álbum. En **Fotos del perfil** el marco sigue siendo 4:5.
- [ ] Probá también un JPEG común y un JPEG cuyos bytes sean JPEG pero conserve nombre o MIME HEIC, como puede entregar el selector. Ambos llegan al recorte y se suben.
- [ ] Elegí una tanda con JPEG y HEIC. Se respeta el orden, cada foto tiene su recorte y omitir una permite seguir con la siguiente.
- [ ] Incluí un archivo ilegible entre dos fotos válidas. Se muestra un aviso de error durante unos cinco segundos y la tanda continúa; no queda un indicador permanente ni se bloquea el editor. Si el siguiente recorte ya abrió, el aviso sigue siendo visible.
- [ ] En el álbum privado, probá una tanda con fotos y video: las fotos pasan por el recortador, el video sigue su recorrido y se conserva el orden.
- [ ] Revisá el indicador y los avisos a 375 px, en Oscuro y Penumbra, y con reducción de movimiento activada.

## Historias: cámara, permiso, visor y vencimiento

Repetí esta checklist cuando cambie la cámara, la pantalla de publicación, el visor o la limpieza de historias. La cámara del navegador **solo funciona por HTTPS** (o en `localhost`), así que no alcanza con abrir la app por IP.

- [ ] Desde **Gente**, deslizá a la derecha y comprobá que abre la cámara; hacia la izquierda tiene que seguir la navegación normal y llevar a **Grupos**. También tiene que abrir con el botón **Nueva historia** (cámara con +) del appbar de Historias, sin depender del gesto.
- [ ] En **Historias**, en el celular, la barra de pestañas de abajo se ve en la lista, vacía, cargando y con un error; se esconde solo con una foto abierta y vuelve al cerrarla. Con la app instalada en iPhone, comprobá que siempre hay cómo volver. Arriba hay un appbar con **Historias** y dos botones de 44 px: **Nueva historia** (cámara con +) y **Personas**. Mientras la hoja **Personas** está abierta, su botón desaparece del appbar y vuelve a aparecer al cerrarla. En la cámara (`/historias/nueva`) también se ve. En compu se mantiene la barra lateral.
- [ ] En la cámara, el video en vivo y la vista previa usan un **marco 9:16 centrado**: lo que se ve al encuadrar es lo que sale en la captura y lo que después se ve en el visor (recorte centrado 9:16). Con una foto elegida del dispositivo, la vista previa muestra la foto completa (contain) igual que en el visor, sin recortar la parte de abajo. **Así se va a ver** queda dentro del marco.
- [ ] Aceptá el permiso de cámara y sacá una foto. Se ve la vista previa, **Repetir** vuelve a prender la cámara y **Publicar** abre el visor. Si hay historias de otras personas, se empieza por la primera de ellas; con **Personas** (o el **riel lateral** en compu) podés saltar a **Tu historia**.
- [ ] Rechazá el permiso (o probá en una compu sin cámara). Aparece el aviso y se puede **elegir una foto del dispositivo**; esa foto también se publica.
- [ ] Con una persona que tenga dos o más fotos, comprobá que hay **una barra por foto**, que la barra de la foto actual se llena en **10 segundos** (arranca cuando la foto terminó de cargar) y que al terminar pasa sola a la siguiente. Las fotos se pasan tocando a la izquierda o a la derecha; al terminar la última foto de la última persona vuelve a aparecer la primera, en bucle, sin pantalla final. El toque derecho con una sola historia también recorre las personas en bucle y el izquierdo vuelve a la anterior (o a la última desde la primera). El swipe horizontal cambia de **pestaña** (Historias → Mensajes o Historias → Grupos), y el vertical cambia de persona y también da la vuelta en los bordes; el visor **no se cierra**. Al volver a una foto, su barra arranca de nuevo.
- [ ] El encabezado con la foto de perfil, el nombre, el tiempo, el contador y las barras queda **siempre visible** sobre la foto; tocar la foto no lo esconde. Las acciones **cámara+** y **Personas** están en el appbar de arriba, fuera de la historia: ya no hay botones flotantes abajo sobre la foto. Las fotos **9:16, 1:1, 16:9, 4:3 y chicas** entran completas en el marco 9:16, sin recortes ni deformarse.
- [ ] El chip **Hecha con IA** queda visible dentro del marco 9:16, debajo del encabezado y sin que lo tape el chrome, en **Oscuro** y **Penumbra**, a 375 px y en escritorio.
- [ ] Mantené presionada la foto, cambiá de pestaña, abrí **Personas** o **Reportar**, o dejá una foto explícita sin revelar: el avance se pausa y sigue al volver. Con el foco del teclado en el appbar, el encabezado, el riel o una acción (por ejemplo **Borrar esta historia**), la barra también se pausa: a los 12 segundos sigue en la misma foto. La barra espaciadora y el botón de pausa/reanudar pausan y reanudan, y la barra refleja el estado.
- [ ] **Borrar esta historia** abre un diálogo propio (nunca el `confirm()` del navegador) que dice qué foto es, avisa que no se puede deshacer, atrapa el foco y lo devuelve al cerrar. Si falla el borrado, muestra el error y **Reintentar** en el mismo diálogo. Después de borrar, el foco queda en un lugar lógico (nunca en el `body`).
- [ ] **Reportar** y **Personas** se abren como diálogos modales reales: el fondo queda inerte, el botón **Personas** del appbar no se ve mientras la hoja está abierta, el foco no se va al fondo, Escape o la X cierran y devuelven el foco al lugar correcto (en el visor, al propio visor para que retome la barra; en el índice, al botón **Personas**, que vuelve a verse). En Reportar, los motivos se marcan con `aria-pressed`, se tocan cómodamente (44 px) y el aviso urgente habla de guardar una captura o no borrar la historia del teléfono.
- [ ] El visor **no es modal**: en compu la barra lateral queda visible y se puede tocar; el índice de atrás queda inerte mientras el visor está abierto. En el celular el visor tapa toda la pantalla y se cierra con la X: las acciones están en el appbar. **Atrás** cierra el visor y deja el índice a la vista; un segundo **Atrás** cambia de pestaña. Cerrar con la X no deja pasos de historial de más, y el swipe horizontal entre pestañas tampoco.
- [ ] Si hay más páginas, al terminar la última historia se pide la siguiente sin sacarte del visor: muestra **Cargando más historias…**, si falla aparece **No pudimos cargar más historias. Probá de nuevo.** con **Reintentar** e **Ir al inicio**, y al terminar lleva el scroll y el foco a la primera historia nueva. Si no hay más páginas, vuelve a la primera historia en bucle.
- [ ] Si una historia venció o la foto no carga, dice **Esta historia ya no está** (se anuncia con `role="status"`), esconde reportar/borrar, avanza rápido y ofrece **Siguiente**.
- [ ] En **compu** (1024×768 y 1440×900): la barra lateral de la app sigue visible, el visor muestra un **riel de personas** a la izquierda (avatar, nombre, cantidad, persona activa con `aria-current`, click y teclado) y un **marco 9:16 centrado** con el chrome adentro; la cámara usa el mismo marco con los controles agrupados. No hay scroll horizontal (`scrollWidth === innerWidth`).
- [ ] Mientras la cámara está prendida, cambiá de app o bloqueá el teléfono. Al volver, la cámara está apagada y se puede volver a prender; no queda el indicador de cámara encendido.
- [ ] Recién publicada, tu historia dice **Revisando la foto** y a los pocos segundos pasa sola a "hace un momento". Desde otra cuenta no se ve hasta ese momento. Parando `mortero-fotos`, queda esperando y nadie más la ve.
- [ ] Con dos cuentas en zonas distintas, primero aparece la más cercana. Si esa persona oculta su distancia, pasa al final.
- [ ] Publicá, recargá la app y abrí la historia desde la lista. La foto se ve, se puede borrar desde el visor propio con **Borrar esta historia** y deja de aparecer.
- [ ] Si podés, adelantá el reloj del servidor de prueba o esperá el vencimiento: la historia deja de mostrarse y su archivo se borra. No alcanza con que desaparezca de la pantalla.
- [ ] Probá con otra cuenta que no sea la dueña: la historia se ve, no aparece el botón de borrar y las bloqueadas o suspendidas no aparecen. Se pide **una sola foto completa por historia** (sin fondo duplicado ni `?s=thumb` en el visor).
- [ ] Desde esa otra cuenta, abrí el visor y **reportá la historia**. En Moderación tiene que aparecer como **Historia**, con la foto guardada como prueba y pixelada hasta destaparla. **Borrar esta historia** la saca del feed y conserva la copia.
- [ ] Revisá la lista, el visor y la cámara a 375 px en **Oscuro** y **Penumbra**, con movimiento reducido (scroll instantáneo, sin animaciones decorativas, barra funcional y pausa con teclado), y en escritorio a 1024 y 1440 px. En Historias (índice y visor) el celular usa el appbar de arriba y no muestra la barra de abajo; en la cámara y el resto de las pantallas la barra de abajo sigue visible. En compu la barra lateral se ve siempre. Nada se sale de la pantalla. El texto sobre fotos claras (nombre, tiempo, avisos de cámara) se lee bien.
- [ ] En la historia de otra persona, **Responder en privado** abre una hoja, el avance se pausa y al enviar se abre el chat con la historia citada. En iPhone y Android, comprobá que el teclado no tape el campo ni **Enviar**. Cuando la historia vence, la cita dice **Esa historia ya no está**.
- [ ] Reaccioná a la historia de otra persona: el botón muestra tu reacción y tocar la misma la saca. Con la cuenta que la publicó, abrí tu historia y comprobá que **Reacciones** muestra quiénes fueron. Nadie más las ve y no llega ninguna notificación.
- [ ] En iPhone (Safari y app instalada) y en Android (Chrome y app instalada), comprobá que la cámara no quede prendida al cerrar la pantalla y que el selector de archivos abra la galería.

Usá una cuenta y fotos de prueba, sin datos personales. No adjuntes capturas con caras, ubicaciones ni credenciales.

## Dejar constancia en el PR

Copiá esta ficha en «Cómo lo probé». Marcá **pendiente** lo que no se probó; no des por cubierta la selección desde Google Fotos con una simulación de escritorio.

```text
Versión/commit probado y URL de staging:
Teléfono, sistema operativo y navegador (versiones):
Modo: navegador / app instalada:
Origen: Google Fotos local / nube / archivos del dispositivo:
Archivo: HEIC real / JPEG / JPEG etiquetado como HEIC:
Destino: perfil / álbum privado:
Resultado: preparación → recorte → subida → recarga:
Tanda, error y continuación:
Pruebas simuladas (por ejemplo, demora o fallo de lectura):
Pendientes y fallos encontrados:
```

Usá imágenes sin datos personales para la evidencia pública. No adjuntes fotos privadas, credenciales ni enlaces de acceso a cuentas de prueba.
