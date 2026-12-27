# Números de la app

Para saber dónde se frena la gente, quiénes se quedan y quiénes no vuelven, sin seguir a nadie. Se ven en **Yo → Números de la app** con el permiso **Números**, que la administración general da desde Moderación → Equipo. Ese permiso no abre el panel de moderación.

## Qué no se hace

- No se registra qué pantallas abre cada persona ni se suma ninguna cookie o servicio de otra empresa.
- No se guarda ningún ID: en `metric_daily` hay una fila por día, solo con totales.
- No se lee el texto de los mensajes. Solo se cuenta si hubo.
- No se cruza con datos del perfil (estado serológico, edad, zona, posición). Si alguna vez hace falta, se charla antes en Discusiones.
- Si un grupo tiene menos de 20 personas, su porcentaje no se muestra.

## Cómo se calculan

El proceso líder los calcula una vez por día, entre las 5 y las 10 de la mañana de Argentina (`apps/api/src/metrics.ts`). La consulta se corta sola a los 60 segundos y no usa procesos en paralelo; si falla, prueba de nuevo a la hora. Abrir la página solo lee la última fila.

| Sección | Qué mira |
|---|---|
| Dónde se frenan | Cuentas creadas hace entre 1 y 5 semanas: qué hicieron en su primera semana. |
| Quiénes se quedan | Cuentas de las últimas 12 semanas con al menos 14 días: cuántas entraron después del día 7, según lo que hicieron en la primera semana. |
| Quiénes no volvieron | De esas mismas, las que no entran hace más de 14 días. |
| Semana por semana | Cuántas entraron pasados 1, 7 y 30 días. Se espera una semana de más para que las cuentas más nuevas no parezcan irse solo por ser nuevas (1 día: hasta 6 días de más). |

## Con qué tropiezan

`apps/api/src/trips.ts` cuenta, por día y por ruta (`POST /users/:id/toques`, sin el ID), cuántas veces hubo:

- **fallas:** errores nuestros (500 o más);
- **demoras:** más de 3 segundos en contestar, sin contar las subidas, que dependen del internet de cada persona;
- **límites:** la persona tocó un tope (429, ver `ratelimit.ts`);
- **rechazos:** el resto de los 4xx. No se cuenta la falta de sesión, y pueden estar bien (una contraseña equivocada).

Son **veces, no personas**: alguien que reintenta diez veces suma diez. Lo de moderación no se cuenta. Cada proceso cuenta en memoria y suma en la base (`trip_daily`) cada 5 minutos y al apagarse. Se borra a los 90 días.

**Qué no ve:** los errores que pasan solo en el teléfono, los pedidos que no llegan al servidor (sin señal, o cortados por Cloudflare), los errores al volver de Google (son una redirección) y los de la conexión en vivo.

## Cuánto tarda en aparecer

La app mide, en una de cada cinco aperturas, cuánto pasa desde que se toca (o se abre) hasta que la pantalla muestra lo suyo (`apps/web/src/features/metrics/screenTiming.ts`). Cuando pasa a segundo plano manda el nombre de la pantalla y los milisegundos a `POST /api/timings`.

- **Es anónimo:** el pedido va sin la cookie de la sesión, y el servidor no guarda la IP, la hora ni el tipo de teléfono. En `timing_daily` solo hay cuántas veces por día cada pantalla tardó hasta tantos milisegundos. Se borra a los 90 días.
- **Las metas:** 9 de cada 10 veces, abrir la app instalada en menos de 1 segundo y cambiar de pantalla en menos de 0,2.
- **Cualquiera puede mandar mediciones inventadas**, porque no se sabe quién las manda. Hay un tope por minuto para que no se llene la base, pero son una guía, no una prueba.
- **Qué no ve:** lo que se dibuja con la app en segundo plano, lo que tarda más de un minuto y a quienes se van antes de que cargue. No separa por teléfono ni por conexión.

## Con cuidado al leerlos

- Que quienes suben una foto se queden más **no prueba** que la foto sea la causa. Sirve para elegir qué probar.
- Las cuentas borradas no aparecen, así que la gente que se va está contada de menos.
- "Entró" es la última conexión en vivo. Una foto o un grupo que la persona ya sacó no se cuenta.
