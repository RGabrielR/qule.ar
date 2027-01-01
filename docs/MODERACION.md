# Protocolo de moderación

Qué hacer con cada reporte, en cuánto tiempo y cuándo avisar a las autoridades. Es para las personas que moderan qule.ar.

> Esto no es asesoramiento legal. Ante un caso grave o con dudas, consultá con alguien que sepa de derecho.

## Por qué importa

En Argentina, una plataforma no responde por lo que publican otras personas **mientras no se entere**. Cuando le llega un aviso de algo claramente ilegal y no actúa, empieza a responder (Corte Suprema, "Rodríguez c/ Google", 2014). Un reporte es ese aviso. **Revisar los reportes rápido es lo que protege a quien usa la app, y también al proyecto.**

**Los números y las señales de este documento son los valores por defecto del código.** Cada instancia los puede ajustar, y sumar señales propias, en una configuración privada (ver "Configuración privada de moderación" en `docs/DEPLOY.md`). En qule.ar, la configuración real la maneja el equipo de moderación en su espacio privado. Las reglas (qué se permite y qué no) son siempre las de este documento y los términos; lo que no se publica es el detalle de cómo se detecta, para que no se pueda esquivar.

## Antes de empezar

- **Tiene que haber al menos dos personas moderando** (administración general en `ADMIN_USER_IDS`, ver `docs/DEPLOY.md`, o equipo con el permiso Reportes), con las notificaciones activadas en la app. Si nadie modera, los reportes se acumulan sin que nadie los vea.
- Ante un reporte urgente, la app les manda una notificación a quienes tienen el permiso Reportes ("Reporte urgente"). Ante un pedido de revisión, a quienes tienen Revisiones.
- Cada persona del equipo puede apagar esos avisos en **Yo → Configuración → Notificaciones → Moderación**. Lo pendiente se sigue viendo en el panel. Que al menos una persona los deje prendidos. Los reportes urgentes por **menor de edad** le llegan siempre a la administración general, aunque lo tenga apagado.
- El panel está en **Yo → Moderación** y muestra primero lo urgente.

## Prioridades

| Prioridad | Motivo del reporte | Tiempo para revisarlo |
|---|---|---|
| **Urgente** | Menor de edad · Contenido íntimo sin consentimiento · Amenazas o violencia | **Dentro de las 24 h**, idealmente en pocas horas |
| Normal | Venta o drogas · Acoso · Perfil falso · Otro | Dentro de las 72 h |

**Motivos sobre menores.** "Menor de edad" (en la app, "Parece menor de 18") es para alguien que parece tener menos de 18, y también para una persona adulta que busca menores o que comparte u ofrece imágenes de menores: quien reporta lo cuenta en el detalle. Hasta el 11/12/2026 había un motivo aparte, "abuso o explotación de menores"; salió del menú para que la app no califique los reportes como delitos (quien reporta cuenta lo que vio y moderación decide), pero los reportes viejos con ese motivo se siguen tratando igual. Los dos tienen el mismo cuidado: cuentan siempre, avisan siempre a la administración general, permiten la suspensión preventiva, no admiten plazo y no muestran fotos. En el resto del documento, "por menor de edad" vale para los dos.

**Cómo se ven los motivos en la app.** Para no calificar nada como delito, quien reporta ve textos que describen lo que vio: "Parece menor de 18", "Contenido íntimo de otra persona", "Agresiones o amenazas", "Ofrece ventas o servicios", "Molesta o insiste", "Perfil falso" y "Otra cosa". **Mis reportes** muestra esos mismos textos. En la base y en este panel se siguen guardando con los nombres de siempre.

**Todo reporte explica qué pasó**, con al menos 100 caracteres. Sin contexto no hay con qué decidir. Para "Parece menor de 18" y "Agresiones o amenazas" alcanza con 20, para que nadie abandone un reporte urgente por el texto.

**Motivos que ya no están:** "fotos inapropiadas" (las fotos explícitas están permitidas y cada quien elige si las ve tapadas) y "spam". Mandar fotos sexuales a quien no las quiere se reporta como **acoso**. La publicidad y las ventas, como **venta o drogas**. Los reportes viejos conservan su motivo.

**Ocultamiento por precaución.** Si un perfil recibe reportes urgentes de **3 personas distintas** que todavía nadie revisó, deja de aparecer en Gente (Todos y Nuevos) y en las listas para invitar a grupos. No es una suspensión: la cuenta sigue funcionando. Vuelve a aparecer cuando moderación cierra esos reportes. Así se limita el daño si nadie llega a revisarlo enseguida.

**Suspensión automática.** Si **5 personas distintas** reportan a la misma cuenta **por el mismo motivo** en **3 semanas** y esos reportes siguen abiertos, a quienes tienen el permiso Suspensiones (y a la administración general, siempre) les llega un aviso, y en el reporte aparece cuándo se suspende sola. Si en **24 horas** nadie descarta esos reportes ni actúa, la app suspende la cuenta. Queda en Suspendidas como "Automática, falta revisarla": alguien del equipo la **mantiene** o **reactiva la cuenta**, y la persona puede pedir una revisión como en cualquier suspensión.

- **Qué no cuenta:** el motivo "otro", reportar varias veces a la misma persona, los reportes descartados, los de hace más de 3 semanas y los de cuentas con menos de 48 horas o suspendidas, y los de personas cuyos reportes no cuentan (ver más abajo). Así no sirve para atacar a alguien con cuentas recién creadas.
- **Al equipo no lo suspende sola:** si pasa con alguien del equipo, le avisa a la administración general.
- **Lo público se borra recién cuando una persona la mantiene.** Al suspender sola, la app guarda la prueba pero no borra los mensajes en grupos, las fotos ni los álbumes, por si fue un ataque. Se borran cuando alguien del equipo la **mantiene** (en Suspendidas o al responder una revisión).
- **Si no corresponde:** descartá los reportes antes de que se cumplan las 24 horas, o reactivá la cuenta después.

## Grupos

- **Se pueden reportar** al abrir la vista previa del grupo o desde **Ver detalles** si ya sos parte. Los motivos son los mismos que para las personas.
- **Ocultamiento por precaución:** con reportes urgentes de 3 personas distintas, el grupo deja de aparecer al explorar y no acepta pedidos de ingreso ni invitaciones hasta que moderación lo revise.
- **Dar de baja** (botón en el reporte, con motivo obligatorio): el grupo desaparece para todo el mundo, incluidos sus miembros, y queda guardado **90 días** como prueba, sin que nadie de la app lo vea. Después se borra del todo, y los reportes conservan la copia del nombre y la descripción. Si fue un error, se reactiva desde la pestaña "Grupos de baja".
- **Si el dueño borra un grupo con reportes**, o se va la última persona, no se borra: se da de baja igual que arriba, así no se pierde la prueba.

### Grupos abiertos

El dueño puede elegir, al crear el grupo o al editarlo, que sea **abierto**: se entra en el momento, sin que nadie acepte la solicitud. Lo puede cambiar cuando quiera; quien ya entró se queda. Las solicitudes que estaban pendientes al abrirlo siguen ahí, y esas personas también pueden entrar solas.

Si el grupo era cerrado, abrirlo no expone lo que se habló antes: **quien entra directo ve los mensajes desde el momento en que se abrió**, y nada de lo anterior (ni historial, ni citas, ni fotos, ni audios). Quienes ya eran parte siguen viendo todo, y a quien aceptan o invitan también le aparece todo, como en cualquier grupo. En el chat queda el aviso "Este grupo ahora es abierto: cualquiera puede entrar" mientras siga abierto. Si se cierra y se vuelve a abrir, para quien entre después cuenta la última apertura. Está en `apps/api/src/groupHistory.ts`.

Siguen pasando por solicitud quienes figuran abajo, en "Siempre pasan por solicitud". El chat general y "Nadie brinda solo" no tienen esta opción.

### Ingreso directo a "Nadie brinda solo"

El **24 y el 25 de diciembre de 2026, y desde el 31 a las 12 hasta que termina el 1 de enero de 2027** (hora de Argentina), se entra a ese grupo sin que nadie acepte la solicitud. El 31 arranca al mediodía para que nadie tenga que estar pendiente desde temprano. Los demás días se entra con solicitud. Está en `apps/api/src/openEntry.ts`.

Siempre pasan por solicitud, también esos días y en los grupos abiertos:

- quien fue **expulsado o rechazado** alguna vez en ese grupo, aunque ya hayan pasado los 7 días de espera;
- quien está **bloqueado por el dueño o un moderador** del grupo (el bloqueo de otro miembro no cuenta);
- quien está **oculto por precaución** (ver más arriba).

Si el grupo queda oculto por precaución, no entra nadie hasta que moderación lo revise. **Esas noches tiene que haber alguien de guardia.** 

**Para cortar el ingreso directo en el momento,** el dueño o un moderador del grupo abre el menú del chat y toca **Cerrar ingreso directo**. Desde ahí se entra con solicitud; quienes ya entraron se quedan, y el aviso y los colores siguen. Se vuelve a abrir desde el mismo menú. Queda cerrado hasta que alguien lo reabra: si se cerró en Nochebuena, el 31 sigue cerrado. El botón aparece solo esos cuatro días.

**Entre noche y noche, el grupo descansa** (`apps/api/src/nochebuenaRest.ts`). Es para esas noches: si quedara abierto con todo lo que se habló, sería un grupo más. Se vacía el **26 a las 17** y el **2 de enero a las 2**. Las dos horas anteriores, un aviso fijo arriba del chat lo cuenta. En ese momento:

- se borran los mensajes, con sus fotos y audios. Los que son prueba de un reporte abierto o que terminó en una medida no se borran: se ocultan del chat y quedan para moderación;
- la gente queda adentro: quien estuvo en Navidad lo encuentra solo el 31, sin volver a pedir;
- se cancelan las solicitudes y las invitaciones sin responder. Las rechazadas y las expulsiones quedan, porque deciden quién entra directo la noche siguiente.

Mientras descansa está oculto para todo el mundo, también para quien lo administra: no aparece en Grupos ni en Explorar, y no se puede leer, escribir, pedir entrar ni invitar. Quien abre el link, o tenía el chat abierto cuando se vació, ve un agradecimiento y cuándo vuelve. Si es parte, desde ahí puede silenciarlo o irse. No se puede reportar mientras descansa, porque está vacío.

## Historias

- **Se pueden reportar** desde el visor, con el botón de la bandera. Solo las historias de otras personas, mientras sigan vigentes.
- **La copia queda como prueba** aunque la historia venza o su autora la borre. En Moderación aparece como **Historia** y se puede borrar con **Borrar esta historia**.
- **Cada historia dura 24 horas** y después se borra sola. Si tenía un reporte abierto o una medida, la copia se conserva (ver "Las pruebas").
- **Reacciones y respuestas:** las reacciones las ve solo quien publicó la historia y se borran con ella. No aparecen las de personas bloqueadas o suspendidas. Una respuesta es un mensaje privado común: se reporta desde el chat.
- **Las historias explícitas** las marca el mismo modelo local que las fotos de perfil y se ven tapadas en la tarjeta y en el visor para quien eligió tapar fotos explícitas. Se pueden destapar desde el visor.
- **Nadie más las ve hasta que el modelo las revisa.** Mientras tanto, quien publicó la ve con "Revisando la foto". Van primero en la cola, así que tarda unos segundos. Si el modelo está caído, esperan: no salen sin revisar. Si una foto no se puede revisar, sale tapada para quien eligió taparlas.
- **El orden:** primero las de personas más cercanas, con la misma regla que Gente. Si alguien esconde su distancia o no tiene ubicación, no se usa y va al final.
- **La foto en tamaño completo lleva escrito el nombre de quien la mira.** Las miniaturas no: son chiquitas y así la lista carga rápido.

## Nombres de grupos que no se permiten

Un grupo **no se puede crear ni editar** si el nombre o la descripción apuntan a:

- **menores** ("+14", "-18", "15 años", "sub 18", "menorcitos", "teens", "busco menores"…). Además, el intento le llega a moderación como alerta urgente sobre quien lo intentó;
- **vender o comprar** cosas o servicios ("vendo", "venta", "precio", "$ 500", "stock", "delivery"…);
- **masajes, acompañantes o servicios sexuales**;
- **convocatorias explícitas a sexo en lugares donde otras personas lo pueden ver sin querer** ("sexo en la plaza", "garchar en parques", "coger en baños públicos"…);
- **llevar gente a Telegram o Zangi** ("Telegram", "telegran", "t.me/…", "tg://…", "Zangi"…). Ver "Telegram y Zangi", más abajo.

**Encuentros sexuales en lugares públicos: se mira la conducta, no la palabra** (discusión #270). "Cruising" por sí solo no se bloquea: también puede ser ir a un sauna, a un bar o conocer gente. Lo que no se permite es **organizar encuentros sexuales en lugares donde otras personas los puedan ver sin querer** (vía pública, plazas, baños públicos, transporte): el art. 129 del Código Penal sanciona la exhibición obscena expuesta a la vista involuntaria de terceros, más grave si la pueden ver menores. En lugares privados o habilitados, sí.

- **Coordinar un encuentro** ("nos vemos en tal plaza", "te encuentro en tal lugar"): no se actúa. Lo que dos personas adultas arreglan es asunto suyo.
- **Un relato** ("estuve en ese baño y…"): es algo que ya pasó. No se actúa.
- **Una convocatoria concreta a tener sexo donde otras personas lo pueden ver sin querer** ("vamos a coger en el baño de tal lugar"): si se reporta, se borra el mensaje y se le avisa a la persona. Se suspende solo si repite, o de entrada si hay menores en juego. Siempre queda registrado qué se hizo.

La moderación no está encima de lo que la gente conversa: se concentra donde hay un riesgo real para terceros, sobre todo para menores.

**Las drogas no se filtran por palabras.** Hablar de consumo cuidado y de reducción de daños está permitido, y esos grupos son bienvenidos. Lo que no se permite es vender u ofrecer drogas: eso se reporta a mano (ver "Mensajes", más abajo).

La persona ve un mensaje que explica por qué no se puede. Las listas están en `FORBIDDEN_GROUP` (`apps/api/src/moderation.ts`), probadas para no frenar grupos inocentes: "Promo 2010" o "Juegos de mesa +18" pasan sin problema. Si aparece una forma nueva de esquivarlas, se suma ahí.

Los grupos que **ya existían** con esos nombres se revisan al arrancar la app y van a moderación como alerta automática, con el motivo "menor de edad", "venta o drogas" (para los de venta y servicios) u "otro" (para las convocatorias a sexo en lugares públicos y los que llevan a Telegram o Zangi). No se repiten: si moderación ya lo revisó y el texto no cambió, no vuelve a aparecer.

### Telegram y Zangi

Quien estafa, o busca menores, suele sacar a la gente de qule.ar hacia Telegram o Zangi, donde no hay moderación ni reportes. Por eso, en los grupos (también en el general):

- el nombre y la descripción no pueden nombrar esas apps ni traer sus links;
- los mensajes y las encuestas tampoco: el mensaje no sale y quien lo mandó ve "Por seguridad, en los grupos no se puede hablar de Telegram ni de Zangi, ni pasar sus links. Si alguien te quiso estafar por ahí, reportá su perfil o su mensaje.".

No se reporta a nadie de forma automática: solo se frena el mensaje. Los chats privados no se tocan: ahí dos personas adultas deciden qué contacto se pasan. La lista está en `OFF_PLATFORM` (`apps/api/src/moderation.ts`); "telegrama" y "Zangief" no cuentan. Las formas nuevas de esquivarla se suman en la configuración privada (`offPlatform`).

**Mensajes:** fuera de Telegram y Zangi, las reglas se aplican a nombres y descripciones, no a lo que se escribe adentro. Si alguien vende u ofrece drogas o vende algo en un chat, se reporta con el motivo **"venta o drogas"** y moderación borra el mensaje o suspende la cuenta.

## Alertas automáticas

La app revisa los nombres y las descripciones de los **perfiles y los grupos** cuando se crean o se editan. Si encuentra señales de que puede haber menores, crea un reporte urgente por "menor de edad", marcado como "Alerta automática de la app", y avisa a moderación. **No borra ni oculta nada sola:** lo decide una persona.

Busca edades concretas ("-18", "+14" y cualquier "+" seguido de un número menor de 18, "15 años", "16a", "sub 18"), "menorcito/s" y "teen/s", que no tienen uso inocente en una app de citas, y además:

- **"menores" o "menor de edad"**, salvo negados ("no menores", "sin menores", "nada de menores") o con una edad adulta ("menores a 40"). "Menores de 18" sí cuenta.
- **"secundaria", "secundario" o "liceo"**, solo como estudiante ("voy a la secundaria", "estoy en el liceo", "termino el secundario"). "Perfil secundario" o "exalumnos del liceo" no cuentan.

La lista está en `MINOR_SIGNALS` (`apps/api/src/moderation.ts`). Si aparece una señal nueva, se suma ahí, con su caso en `minor-signals.test.ts`.

## Reportes de mala fe

Hay quien reporta mucho y sin fundamento: para tapar los reportes de verdad, para llenar de avisos a moderación o para intentar que oculten o suspendan a alguien. Quien tiene el permiso Suspensiones (o la administración general) ve la pestaña **Quién reporta**, aparte de Abiertos para que no tape los reportes (la pestaña muestra cuántas cuentas hay para mirar): cuentas que reportan de una forma para mirar, con sus números de los últimos 90 días (cuántos reportes, cuántos descartados, cuántos con una medida y cuántos sin revisar) y por qué aparecen:

- reportó a **5 o más personas o grupos distintos en una hora**;
- de sus reportes ya revisados (al menos 5), **se descartó el 80 % o más**;
- mandó **15 o más reportes en 90 días y ninguno terminó en una medida**;
- **junto con otras cuentas reportó a la misma persona o grupo en un día** (3 o más cuentas), y varias son **nuevas** (menos de 7 días) o **se crearon casi a la misma hora**. Solo aparecen esas cuentas: quien reportó lo mismo desde una cuenta vieja, no.

Ninguna señal decide sola. Puede ser alguien que encontró varios problemas de verdad: mirá sus reportes antes de decidir. Las opciones son:

- **Que sus reportes no cuenten.** Siguen entrando y se ven en la lista (marcados "no cuenta"), pero no ocultan perfiles ni grupos, no mandan avisos, no suman personas en las tarjetas y **no alcanzan para una suspensión preventiva ni automática**. **Excepción: los reportes por menor de edad cuentan siempre** (avisan, suman y alcanzan para una suspensión preventiva): con menores en juego es preferible moderar de más. Se puede deshacer ("Que vuelvan a contar").
- **Descartar sus reportes de la última hora** de una vez (pide confirmación). Los urgentes y los anteriores se revisan de a uno.
- **Suspender** a quien reporta, con el diálogo de siempre.
- **Ignorar** la tarjeta: vuelve solo cuando pasó una hora, la cuenta mandó reportes nuevos y sigue habiendo alguna señal. Si la tarjeta era por reportar a muchas personas en una hora, mientras está activa sus reportes urgentes no mandan avisos; ignorarla los devuelve.

A quien reporta no se le dice nada, ni a quien reporta de buena fe ni a quien quedó marcado. Además hay un tope de 15 reportes por hora y 40 por día por persona. Todo queda en el registro de moderación. El nombre de quien reporta lo ve solo la administración general; el resto del equipo ve "Una cuenta" con los números y puede actuar igual (el panel no recibe el id de la cuenta: cada tarjeta tiene un identificador propio).

## Fotos hechas con IA

Las fotos que **dicen en su propio archivo** que las creó una inteligencia artificial muestran un aviso "Hecha con IA" donde se vean: la grilla, el perfil, los álbumes, el chat privado, las fotos del chat de grupo y la foto del grupo. **No se bloquean ni se esconden**: solo se avisa.

- **Qué se mira:** las marcas que ponen los mismos generadores. Content Credentials (C2PA) de ChatGPT, Gemini, Firefly, Bing, Flux, Ideogram y otros; el campo IPTC `DigitalSourceType` (Midjourney, Meta AI, Apple); y los datos que guardan Stable Diffusion, ComfyUI o NovelAI. Se leen antes de borrar los metadatos y queda guardado solo el resultado.
- **Qué no se mira:** el contenido de la imagen. No hay ningún modelo que "adivine" si una foto es de IA: los que existen se equivocan con muchas fotos reales, y marcar como falsa la foto de una persona real hace daño.
- **En los videos** se miran solo los metadatos del archivo (las cajas chicas del MP4), nunca el video entero: así un video de 80 MB no traba el servidor.
- **El límite:** una captura de pantalla o una foto reenviada por WhatsApp pierde la marca. Que una foto no tenga el aviso **no prueba que sea real**.
- **Fotos reales retocadas con IA** (por ejemplo, con el borrador mágico del celu) quedan registradas como "retocada", pero no llevan el aviso.
- Si alguien usa fotos hechas con IA para hacerse pasar por otra persona, se reporta como **perfil falso**.

El código está en `packages/shared/src/aiProvenance.ts` (lo usan la web y el API) y `apps/api/src/aiOrigin.ts`.

## Qué hacer en cada caso

### Menor de edad
1. **Si es un grupo** que sugiere menores en el nombre, la descripción o lo que pasa adentro, **dalo de baja**. Revisá también a quien lo creó y a quienes participan.
2. Si hay indicios razonables (lo dice el perfil, las fotos, los mensajes), **suspendé la cuenta**. El motivo queda registrado.
3. Si además hay contenido sexual de una persona menor o alguien adulto intentando contactarla con fines sexuales (*grooming*, art. 131 del Código Penal), seguí el caso de abajo.

### Abuso o explotación de menores (el caso más grave)
Incluye contenido sexual de menores y *grooming*.

1. **No descargues, no reenvíes y no hagas capturas del contenido.** Tenerlo o pasarlo es delito (art. 128 del Código Penal), aunque sea para denunciarlo.
2. **Suspendé la cuenta** enseguida. Así deja de estar visible: sus fotos y mensajes desaparecen de la app, pero con un reporte urgente abierto todos sus archivos quedan guardados en el servidor como prueba (ver "Las pruebas").
3. **No borres el mensaje ni la cuenta.** Hace falta como prueba.
4. **Denuncialo** ante el Ministerio Público Fiscal (la Unidad Fiscal Especializada en Ciberdelincuencia, UFECI) o en la policía. Indicá el ID de la cuenta y la fecha, y avisá a quien administra el servidor para que preserve los datos.
5. Seguí las indicaciones de la fiscalía.

### Contenido íntimo sin consentimiento
Fotos o videos íntimos de alguien compartidos sin su permiso. La Ley 27.736 ("Ley Olimpia") lo reconoce como violencia digital.
1. **Borrá el mensaje** desde el reporte ("Borrar mensaje") y **suspendé la cuenta** de quien lo compartió.
2. Si la persona afectada lo pide, ayudala con lo que pueda necesitar para denunciar. La línea 144 (violencia de género) orienta las 24 h.

### Amenazas o violencia
1. Si hay una amenaza concreta contra alguien, **suspendé la cuenta**.
2. Si hay riesgo inmediato, la persona tiene que llamar al **911**. La app no reemplaza eso.

### Venta o drogas, acoso, perfil falso, otro
- Primera vez y leve: descartá el reporte o borrá el mensaje, según el caso.
- Si se repite (el panel muestra cuántos reportes tiene la cuenta en total) o es grave: suspendé.
- Ante la duda, mirá el [Código de conducta](../CODE_OF_CONDUCT.md).

## Fotos tapadas (fotos explícitas)

Un modelo que corre en nuestro servidor marca las fotos del perfil y las historias con genitales o culo al descubierto, para que se vean borrosas a quien eligió taparlas (Configuración → Fotos). **No es un reporte ni una sanción**: subir fotos así está permitido, la marca no baja la foto, no cambia el orden de la grilla y no suma en el historial de nadie (discusión #255). Las historias se tapan en la tarjeta y en el visor; como viven 24 horas, por ahora no aparecen en la pestaña **Fotos tapadas**.

En la pestaña **Fotos tapadas** (permiso Reportes) se corrige al modelo cuando se equivoca:

- **Revisión pedida:** fotos que quien las subió pidió revisar desde Editar perfil.
- **Avisos de la gente:** fotos que el modelo no tapó y alguien que tiene las fotos explícitas tapadas avisó que deberían estarlo (el ojito tachado arriba a la derecha de la foto, en el perfil). Primero las que más gente avisó. A quien avisa se le tapa en el momento; a los demás, recién cuando moderación confirma con **Sí**. Avisa solo quien tiene prendido **Tapar fotos explícitas** (es a quien le tendría que haber llegado tapada). Avisar dos veces de la misma foto no suma, y un aviso sobre una foto que ya está tapada o que moderación ya decidió no se guarda. Cuando moderación decide, se borran los avisos de esa foto: ya no hace falta saber quién avisó.
- **Cuando taparla no alcanza** (parece menor de edad, contenido íntimo sin consentimiento, un deepfake): **Reportar**, debajo de la foto, abre un reporte con la foto anotada, que entra a la cola como cualquier reporte urgente. En esto, mejor moderar de más.
- **Marcadas por el modelo:** las últimas marcadas que nadie revisó, para corregir sin esperar un pedido.
- **Dudosas:** las que el modelo casi marca y nadie revisó, desde la mitad del puntaje mínimo (hoy, de 25 % a 50 %). No están tapadas. Sirven para saber si conviene bajar el puntaje mínimo. Con **Sí** la foto queda tapada, como en los otros filtros.
- **Se revisa en tandas**, como un PR: en cada foto se responde **¿Es explícita?** con **Sí** o **No**, y nada se guarda hasta tocar **Mandar**. Se ven hasta 100 fotos por vez, tapadas; **Ver todas las fotos** las destapa juntas. **Las que ya viste** responde de una vez por las que destapaste y quedaron sin responder: las que nadie miró no se tocan. Lo marcado se conserva al cambiar de filtro o salir de la pantalla, mientras no se cierre la pestaña del navegador. Si otra persona del equipo ya decidió una foto, vale lo que decidió primero.
- **No** la destapa; **Sí** la deja tapada. El modelo no vuelve a tocar lo que decidió moderación. Queda en el registro, con la foto como destino (no la cuenta).
- Cuenta como explícito solo genitales o culo al descubierto. Torsos sin remera, malla o ropa interior, no.

### Calibrar el modelo

Cada decisión de esta pestaña es un ejemplo con la respuesta correcta. Debajo de las fotos, **Calibración del modelo** muestra:

- cuántas decisiones hay, y la meta: 150;
- con el puntaje mínimo de ahora (50 %), cuántas tapó de más y cuántas se escaparon;
- qué puntaje se equivocaría menos;
- de las **dudosas**, cuántas se decidieron, cuántas eran explícitas y cuántas faltan;
- qué creyó ver el modelo en las que se escaparon. Por ejemplo, `BUTTOCKS_COVERED` en una foto con el culo al descubierto.

Cuando se llega a la meta:

1. Alguien con acceso a la base corre `GET /api/admin/explicit/calibration` (o mira el resumen en la pestaña) y abre un PR que cambia `DEFAULT_MIN_SCORE` en `apps/api/src/explicit/queue.ts`, con esos números en la descripción.
2. Las fotos que el modelo ya revisó se pueden volver a marcar con el puntaje nuevo sin pasarlas otra vez por el modelo, porque cada foto guarda su puntaje. Las que decidió moderación no se tocan:
   `update photo set explicit = explicit_score >= <nuevo> where explicit_reviewed_at is null and explicit_score is not null;`
3. Ojo con la muestra: no es al azar. Son las fotos que el modelo marcó, las que pidieron revisar y las que la gente avisó. Sirve para mover el puntaje mínimo, no para medir qué tan bueno es el modelo en general. Por debajo del puntaje mínimo casi todo viene de pedidos y avisos: antes de bajarlo, hay que terminar de revisar las **dudosas**.

**Compartir con NudeNet** (github.com/notAI-tech/NudeNet): se comparten solo números. Por ejemplo, el puntaje que mejor funciona para fotos de perfil o qué clases confunde (culo cubierto contra descubierto). **Las fotos nunca salen del servidor**, ni siquiera para mejorar el modelo.

## Las pruebas

Al reportar, la app guarda una copia de lo reportado: el texto del mensaje y sus fotos, la foto de una historia o, si se reporta un perfil por algo urgente, sus fotos públicas. Esa copia **no se borra aunque la persona desenvíe el mensaje, borre la foto o borre su cuenta**. El reporte también queda aunque se borre alguna de las dos cuentas.

- Si **descartás** el reporte, la copia se borra.
- Si el servidor no puede borrar un archivo en el momento, lo reintenta solo; antes de borrarlo vuelve a comprobar que no sea prueba de otro reporte.
- Si el reporte **termina en una medida** (borrar el mensaje o suspender), la copia se conserva como prueba.
- **Al suspender de forma permanente o preventiva** se borra lo público de la persona: sus mensajes en grupos (también los que tenía en cola), sus reacciones en grupos, sus fotos, álbumes, videos, historias y las fotos que mandó por privado. Quienes tienen los grupos o las charlas abiertas lo ven desaparecer en vivo. Antes de borrar se guarda la prueba: si tiene un reporte urgente abierto o que terminó en una medida, **todos** sus archivos quedan guardados con ese reporte; los demás reportes sobre su perfil guardan sus fotos públicas. Los textos de sus mensajes privados no se borran: son privados y son la prueba de quien los recibió. Si después se reactiva la cuenta, lo borrado no vuelve.
- **Con un reporte abierto por menor de edad no se puede poner un plazo**, porque la cuenta volvería sola. Se suspende sin plazo o, si el reporte no corresponde, se descarta antes.
- **Si el reporte por menor de edad llega durante una suspensión con plazo**, la cuenta tampoco vuelve sola: al acercarse el vencimiento, la suspensión se extiende de a un día hasta que alguien revise el reporte. Queda en el Registro. Si se descarta, la suspensión vence sola, como mucho un día después.
- **Las fotos de un reporte se ven pixeladas.** Con el permiso Reportes, la tarjeta muestra las fotos del reporte muy pixeladas, lo justo para saber de qué tipo de imagen se trata. Cada toque la muestra un poco más nítida, así nadie se encuentra de golpe con algo fuerte. La versión nítida recién llega al celu en el último toque, y verla queda en el Registro. No se guardan en el dispositivo.
- **Las de reportes por menores no se muestran**, ni pixeladas: ahí se suspende y se denuncia (ver arriba), y no hace falta que nadie las mire.
- **Las capturas que adjunta quien reporta** se ven igual: pixeladas, de a un toque, y verlas nítidas queda en el Registro. Hace falta también el permiso Verificar fotos, porque una captura de una charla puede mostrar quién reportó. El panel le dice quién fue solo a la administración general, pero quien ve la captura a veces lo puede deducir. No lo cuentes. Nadie puede abrir la de un reporte propio o sobre su propia cuenta. Se guardan cifradas, se borran al descartar el reporte, y no se pueden adjuntar a los reportes por menores ni a los de un grupo.
- El resto de los archivos guardados (videos) no se muestran ni hace falta descargarlos. Si una fiscalía los pide, quien administra el servidor los entrega.

### Verificar fotos de álbumes privados

Con el [piloto de marca invisible](ALBUM-WATERMARK.md) activo, abrí **Verificar foto** desde el reporte. Si la persona adjuntó una captura al reportar, ya aparece cargada en Moderación. Elegí la foto original de una cuenta vinculada al caso e indicá el ID de la cuenta que querés verificar. Por defecto se propone la cuenta reportada. Podés ajustar el área en ambas imágenes si la captura incluye bordes o muestra solo una parte de la foto.

El panel identifica quién subió la foto original. Si la marca coincide, también muestra a qué cuenta se entregó esa copia. La coincidencia es un indicio para revisar junto con la demás evidencia. Puede haber circulado entre varias personas antes de que se tomara la captura.

Tras guardar una coincidencia, **Acción** permite enviar una respuesta privada que la persona puede leer en **Yo → Configuración → Mis reportes**. Los reportes aparecen desde que se envían. Cada uno muestra el texto enviado y la respuesta en el mismo hilo. El aviso abre el hilo directamente. Desde la misma pestaña, se puede borrar un mensaje reportado con un motivo o confirmar la suspensión dentro de la misma pestaña si la copia coincide con la cuenta reportada y quien modera tiene el permiso.

La consulta queda en **Registro** con el reporte y la acción. La captura que adjunta la persona al reportar se guarda cifrada y se elimina si se descarta el reporte. Si moderación carga una captura solo para verificarla, el verificador no conserva el archivo. El panel habilita la herramienta en reportes de personas abiertos o que terminaron en una medida, con ambas cuentas identificadas. Los reportes por menor de edad siguen el protocolo correspondiente.

## Cómo se decide una medida

Lo que acordó el equipo en la discusión #365.

- **Se actúa en el momento** ante menores, amenazas y contenido íntimo sin consentimiento.
- **En el resto, de menor a mayor:** primero se avisa o se borra el mensaje. Se suspende si se repite o si es grave.
- **Se modera la conducta, no la ideología.** Tampoco las peleas personales: que dos personas se lleven mal no es motivo para una medida.
- **Si conocés a alguna de las partes o estás en el medio, lo decide otra persona del equipo.**
- **Si alguien del equipo reactivó una cuenta, no la vuelvas a suspender sin hablarlo antes**, salvo que sea urgente.

### Antisemitismo y otros discursos de odio

- **Es motivo de medida** atacar o incitar al odio contra personas por ser judías: insultos, estereotipos, negar o celebrar el Holocausto, o culparlas por lo que hace un gobierno.
- **No es motivo de medida** criticar a un gobierno, a un Estado o a una ideología.
- Vale lo mismo para cualquier religión u origen.

## Reglas para quien modera

- **Mirá solo lo necesario** para resolver el reporte: el mensaje o el perfil reportado. Nada más. Son datos personales, y muchas veces sensibles (Ley 25.326).
- **No compartas** fuera del equipo de moderación nada de lo que ves en un reporte.
- **Escribí siempre el motivo** al suspender. Queda registrado y es lo que ve la persona suspendida.
- **Hay plantillas** para suspender, dar de baja un grupo, responder una revisión y responderle a quien reportó. Primero aparecen las que van con el motivo del reporte. Son un punto de partida: leelas antes de mandarlas y editalas para que cuenten lo que pasó de verdad. Están en `packages/shared/src/reasonTemplates.ts`.
- **Elegí el plazo** cuando apliques una suspensión con el permiso Suspensiones. Puede durar horas, días, meses o ser permanente. La temporal conserva el contenido, pausa los mensajes en cola y devuelve el acceso al vencer. La cuenta vuelve a aparecer en Gente cuando el servidor registra el vencimiento, hasta 30 minutos después. Las preventivas y automáticas se revisan desde Suspendidas.
- **Cuidado con los reportes falsos.** Si muchas cuentas nuevas reportan a la misma persona sin motivo, puede ser un ataque. Descartá esos reportes y, si hace falta, suspendé a quienes los mandan.
- **Mientras dura,** a la cuenta no le llegan avisos al celular. Al vencer o levantarse la suspensión, le vuelven a llegar solos.
- **Si te equivocaste**, la suspensión se puede levantar desde la pestaña Suspendidas. Lo que se borró al suspender (mensajes en grupos, fotos y álbumes) no vuelve.

## Permisos del equipo

Quien administra en general (las cuentas de `ADMIN_USER_IDS` o `ADMIN_EMAILS` en el servidor) puede todo. Al resto del equipo se le dan permisos chicos de a uno, desde el panel en la pestaña **Equipo** o desde el perfil de la persona con el botón **Moderación** (solo lo ve la administración general):

| Permiso | Qué permite |
|---|---|
| Reportes | Ver los reportes, descartarlos y borrar el mensaje reportado. Suspender hasta 3 días ante un reporte abierto y, si es por menor de edad, de forma preventiva (ver abajo) |
| Suspensiones | Suspender y reactivar cuentas |
| Revisiones | Responder los pedidos de revisión de suspensiones (mantener o levantar) |
| Verificar fotos | Ver las capturas adjuntas a los reportes y compararlas con fotos de los álbumes privados de las cuentas vinculadas a un reporte. También requiere Reportes |
| Sugerencias | Publicar en GitHub, pasar a devs o descartar lo que llega al buzón. Leerlo, lo puede todo el equipo de moderación |
| Devs | Tomar las sugerencias que se pasaron a devs, desde **Yo → Para devs** o con un agente de IA. No entra a Moderación ni lee el buzón sin revisar |

**Antes de pasar una sugerencia a devs** sacá nombres, teléfonos y cualquier dato de una persona, igual que para publicarla: quien programa puede leerla con una IA de otra empresa. Si se escapó algo, borrala desde Para devs. Las que se mandaron antes de que el formulario avisara que las puede leer una IA (el panel lo dice en cada una) no se pueden pasar a devs, y tampoco hay que leerlas con una IA: se publican sin datos personales o se descartan.

**Suspensiones cortas.** Quien tiene el permiso Reportes, sin Suspensiones, puede suspender una cuenta por horas o por hasta **3 días**. Sirve para frenar a alguien en el momento, por ejemplo ante insultos o acoso en un grupo. La cuenta vuelve sola al vencer el plazo y conserva su contenido.

- Hace falta un **reporte abierto que haya mandado otra persona** y que cuente (ver "Reportes de mala fe"): nadie reporta y suspende por su cuenta. Como al suspender se cierran los reportes, para repetirla tiene que llegar uno nuevo.
- **Si es grave o ya pasó antes, no uses la corta:** dejá el reporte abierto y avisale a alguien con el permiso Suspensiones.
- No se puede suspender así a nadie del equipo de moderación (quien solo tiene Devs no modera, así que sí), ni con un reporte abierto por menor de edad: ahí va la preventiva.
- Queda en el Registro con el plazo, y la persona puede pedir una revisión como siempre.

**Suspensión preventiva por menor de edad.** Con un reporte abierto por "menor de edad" y indicios suficientes, quien tiene solo el permiso Reportes puede suspender la cuenta en el momento, sin esperar a alguien con Suspensiones. Le llega un aviso a quienes tienen Suspensiones (a la administración general, siempre) y la cuenta aparece en Suspendidas como "Preventiva, falta revisarla": otra persona la **mantiene** o **reactiva la cuenta**. Quien la hizo no la puede confirmar, y quien la había reportado tampoco. Alcanza cualquier reporte por menor de edad, aunque venga de una cuenta cuyos reportes no cuentan (ver "Reportes de mala fe"). Igual que cualquier suspensión, la persona puede pedir una revisión.

**Ritmo del general.** La administración general elige cuántos mensajes puede mandar cada persona cada 2 minutos en el chat general (de 1 a 6), desde los detalles del General. Vale en el momento y queda en el Registro.

Solo la administración general puede dar de baja o reactivar grupos, ver quién mandó cada reporte, dar y sacar permisos, suspender a alguien del equipo y ver el **Registro**. A la administración general no la puede suspender nadie desde la app. Nadie del equipo ve mails, IPs ni datos de salud. Los permisos se chequean en el servidor, no solo escondiendo botones.

Cada acción (descartar, borrar un mensaje, suspender, reactivar, responder una revisión, dar de baja un grupo, cambiar permisos) queda en el **Registro**: quién, cuándo, sobre qué y por qué.

## Pedidos de revisión

Quien está suspendido ve el motivo al entrar y puede **pedir una revisión** desde la app, en privado. Un pedido por suspensión, y puede sumar algo más una sola vez mientras no haya respuesta. Le llega un mail avisando la suspensión (sin el motivo) y otro cuando hay respuesta.

- Lo revisa alguien con el permiso **Revisiones**. Quien suspendió no puede resolverlo si hay otra persona con ese permiso; si no hay nadie más, puede, y queda registrado. Lo mismo vale para quien había reportado a la cuenta (discusión #523).
- El panel muestra el motivo, lo que escribió la persona y los reportes que terminaron en la medida, **sin decir quién reportó**.
- La respuesta es obligatoria y la persona la lee en la app. Si se levanta, la cuenta vuelve a funcionar enseguida.

## Pedidos de supresión de datos

Cualquier persona puede pedir que borremos su cuenta y sus datos (Ley 25.326), aunque esté suspendida. Lo más simple es "Borrar mi cuenta", en **Yo**. Si no puede entrar y escribe a privacidad@qule.ar:

1. **Verificar:** el pedido tiene que llegar desde el mail de la cuenta. Si no, se le pide que escriba desde ese.
2. **Acusar recibo** el mismo día. El plazo es de 5 días hábiles desde que llegó.
3. **Revisar la cuenta** en **Personas**. Si tiene reportes urgentes abiertos (menores, contenido íntimo, amenazas), primero se resuelven: puede hacer falta conservar datos.
4. **Borrar** con "Borrar cuenta" en **Personas** (solo la administración general). Usa el mismo código que "Borrar mi cuenta": lo que sea prueba de un reporte queda guardado y el resto se borra. Queda en el registro, sin el mail.
5. **Confirmar por mail** qué se borró y qué queda (copias de seguridad, que se borran solas, y la prueba de un reporte, si la hay).

## Pendiente

- **Un canal privado de contacto**, por mail, para quien quiere apelar una suspensión o pedir ayuda. Depende del servicio de mails (discusión #25).
- **Mirar este protocolo cada tanto** y ajustarlo con lo que vaya pasando.
