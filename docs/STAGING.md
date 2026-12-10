# Checklist de staging

Probá la versión integrada que se propone desplegar, con una cuenta y fotos de prueba. `npm run check` y una prueba aislada del conversor no reemplazan el recorrido en el teléfono.

## Fotos: selector, preparación, recorte y subida

Repetí esta checklist cuando cambie el selector de fotos, la conversión HEIC/HEIF, el recortador o su integración con el editor de perfil. Antecedentes: [issue #83](https://github.com/RGabrielR/qule.ar/issues/83) y [PR #84](https://github.com/RGabrielR/qule.ar/pull/84).

Hacé el recorrido completo en **Fotos del perfil** y en **Álbum privado**, desde el mismo teléfono y por la URL HTTPS de staging (por ejemplo, el túnel de prueba):

- [ ] Elegí una HEIC/HEIF real desde el selector nativo de **Google Fotos**, usando el archivo original. Si viene de la nube, probá también ese origen. Adjuntar una HEIC local desde la compu no cubre este caso.
- [ ] Mientras se lee y convierte, aparece «Preparando foto…» con un indicador en la grilla correspondiente. El recortador abre recién cuando la imagen está lista y se ve correctamente.
- [ ] Mové la imagen, ajustá el zoom, confirmá el recorte y subila. Recargá y abrí la foto para comprobar que quedó guardada con el recorte elegido.
- [ ] Probá también un JPEG común y un JPEG cuyos bytes sean JPEG pero conserve nombre o MIME HEIC, como puede entregar el selector. Ambos llegan al recorte y se suben.
- [ ] Elegí una tanda con JPEG y HEIC. Se respeta el orden, cada foto tiene su recorte y omitir una permite seguir con la siguiente.
- [ ] Incluí un archivo ilegible entre dos fotos válidas. Se muestra un aviso de error durante unos cinco segundos y la tanda continúa; no queda un indicador permanente ni se bloquea el editor. Si el siguiente recorte ya abrió, el aviso sigue siendo visible.
- [ ] En el álbum privado, probá una tanda con fotos y video: las fotos pasan por el recortador, el video sigue su recorrido y se conserva el orden.
- [ ] Revisá el indicador y los avisos a 375 px, en Oscuro y Penumbra, y con reducción de movimiento activada.

## Historias: cámara, permiso y vencimiento

Repetí esta checklist cuando cambie la cámara, la pantalla de publicación, el visor o la limpieza de historias. La cámara del navegador **solo funciona por HTTPS** (o en `localhost`), así que no alcanza con abrir la app por IP.

- [ ] Desde **Gente**, deslizá a la derecha y comprobá que abre la cámara; hacia la izquierda tiene que seguir la navegación normal y llevar a **Grupos**. También tiene que abrir con el botón **Agregar** de Historias, sin depender del gesto.
- [ ] Aceptá el permiso de cámara y sacá una foto. Se ve la vista previa, **Repetir** vuelve a prender la cámara y **Publicar** abre el visor. Si hay historias de otras personas, se empieza por la primera de ellas; con **Personas** podés saltar a **Tu historia**.
- [ ] Rechazá el permiso (o probá en una compu sin cámara). Aparece el aviso y se puede **elegir una foto del dispositivo**; esa foto también se publica.
- [ ] Con una persona que tenga dos o más fotos, comprobá que hay **una barra por foto**, que la barra de la foto actual se llena en **10 segundos** y que al terminar pasa sola a la siguiente. Las fotos se pasan tocando a la izquierda o a la derecha. El swipe horizontal cambia de **pestaña** (Historias → Mensajes o Historias → Grupos), y el vertical cambia de persona; el visor **no se cierra**. Al volver a una foto, su barra arranca de nuevo.
- [ ] El encabezado con la foto de perfil, el nombre, el tiempo y las barras queda **siempre visible**; tocar la foto no lo esconde.
- [ ] Mantené presionada la foto o cambiá de pestaña: el avance se pausa y sigue al volver. Si la foto está tapada por ser explícita, la barra no corre hasta que elijas verla.
- [ ] Mientras la cámara está prendida, cambiá de app o bloqueá el teléfono. Al volver, la cámara está apagada y se puede volver a prender; no queda el indicador de cámara encendido.
- [ ] Publicá, recargá la app y abrí la historia desde la lista. La foto se ve, se puede borrar desde el visor propio con **Borrar esta historia** y deja de aparecer.
- [ ] Si podés, adelantá el reloj del servidor de prueba o esperá el vencimiento: la historia deja de mostrarse y su archivo se borra. No alcanza con que desaparezca de la pantalla.
- [ ] Probá con otra cuenta que no sea la dueña: la historia se ve, no aparece el botón de borrar y las bloqueadas o suspendidas no aparecen.
- [ ] Desde esa otra cuenta, abrí el visor y **reportá la historia**. En Moderación tiene que aparecer como **Historia**, con la foto guardada como prueba y pixelada hasta destaparla. **Borrar esta historia** la saca del feed y conserva la copia.
- [ ] Revisá la lista, el visor y la cámara a 375 px en **Oscuro** y **Penumbra**, con movimiento reducido, y en escritorio. La barra de abajo se ve siempre, también dentro de la cámara y del visor, y nada se sale de la pantalla.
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
