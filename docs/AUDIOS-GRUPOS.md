# Piloto de notas de voz en grupos

Las notas de voz solo están disponibles en grupos habilitados. Con el campo de mensaje vacío, tocá el micrófono para grabar. La onda responde a tu voz y el mismo botón cambia a **Mandar audio**. Para descartar la grabación, usá el tacho. Al llegar a los 30 segundos, la nota queda lista y se manda cuando tocás el botón. El límite inicial es de 30 segundos y 2 MiB por grabación. Las cuentas con menos de 24 horas de antigüedad esperan para enviar, y se aplica el mínimo más alto si el grupo configuró uno. Las notas siguen el modo lento y la cola del grupo.

## Activar o pausar

- `GROUP_AUDIO_PILOT_IDS` contiene los IDs de grupos habilitados, separados por comas. Por defecto está vacío. General queda excluido. El servidor necesita FFmpeg y FFprobe, incluidos en la imagen de producción.
- Dueño y moderadores pueden pausar los envíos en **Opciones del grupo**. Las notas ya enviadas se siguen reproduciendo. Quitar un ID de la configuración y recrear el servicio retira el acceso desde el chat para todo ese grupo.
- Antes de activar en producción, probar con cuentas y notas sintéticas en Safari en iPhone y Chrome en Android. Verificar permisos denegados, interrupciones, reproducción cruzada, reintento sin duplicados, reportes, pausa y acceso de una cuenta ajena al grupo.

## Privacidad y reportes

La app pide el micrófono cuando tocás grabar. El archivo se normaliza y se guarda cifrado. El chat comprueba membresía, bloqueos y visibilidad al servirlo. Las citas y las notificaciones identifican el tipo de mensaje sin incluir el audio.

Cada nota publicada tiene su propia burbuja. Tocá **Reproducir audio** para escucharla, o movete por la onda para ir a otro punto. El color marca lo que ya se reprodujo. Para reportarla, abrí el menú del mensaje.

Desde ese menú también se puede **guardar o compartir**. La copia es un video con la onda, la marca de qule.ar y el nombre, el código de cuenta y la fecha de quien la guardó. El servidor lo arma en el momento y no lo guarda (`groupAudioShare.ts`). No dice de quién es la voz. Como un audio puede circular, la primera vez que alguien toca el micrófono en cada dispositivo, la app se lo avisa.

En la beta se usan los umbrales de los adjuntos de grupos. Un reporte urgente que cuenta oculta la nota al instante. Para otros motivos hacen falta tres cuentas distintas con al menos 48 horas cuyos reportes cuenten. La nota se puede escuchar desde el reporte con permiso **Reportes**. Si hay un reporte urgente abierto, se necesita **Suspensiones** para restaurarla. El borrado libera el archivo cuando ya no es evidencia de un reporte.

Para ampliar el piloto, revisar la reproducción entre dispositivos, los errores de envío y el tiempo de procesamiento. Juntar con moderación cuántos reportes requirieron intervención y si pudieron atenderlos. Empezar en un grupo antes de ampliar a los cinco propuestos en la [discusión #309](https://github.com/RGabrielR/qule.ar/discussions/309).
