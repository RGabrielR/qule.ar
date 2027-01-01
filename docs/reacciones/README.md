# Reacciones

Los íconos de los toques y de las reacciones a mensajes. Están dibujados en el mismo mundo que el logo (el mate culo):
el degradé de amarillo a magenta, el crema de la bombilla y la raya negra como detalle.

Los que usa la app están en `apps/web/public/reacciones/` (estilo 1, Degradé). El botón de toque sin usar es el rayo en contorno (`toque.svg`).

| Clave | Nombre | Para qué | Cómo se mueve |
|---|---|---|---|
| `hola` | Hola | Un mate recién cebado, con humito: el saludo | El mate saluda de lado a lado y sale humito |
| `fuego` | Fuego | Estás que ardés | La llama crece, se achica y se dobla |
| `rayo` | Rayo | Me electrizaste | Cae de arriba, pega y le corre un brillo |
| `lengua` | Lengua | Con ganas, en tono pícaro | Se mete, sale y lame para los dos lados |
| `ojitos` | Te miro | Te estoy mirando | Parpadean, miran para el otro lado y vuelven |
| `ganas` | Con ganas | El diablito | Cabecea y levanta las cejas |
| `durazno` | Durazno | El culito de la marca: un piropo directo | Se menea, con la hoja para el otro lado |
| `corazon` | Corazón | Me gustás (dibujo de Shodric) | Dos latidos |
| `enamorado` | Enamorado | Me encantaste | Le laten los ojos |
| `risa` | Jaja | Me hiciste reír. Solo para mensajes: no se manda como toque | Se sacude de risa y le saltan las lágrimas |

## Cómo se animan

Cada archivo tiene el dibujo entero, separado en piezas (`<g id="…">`), y `brindis.svg#izquierda` muestra solo esa: así se mueven por separado desde `styles.css` con un solo archivo. Las piezas de cada una están en `apps/web/src/reactions.ts`, de atrás hacia adelante. Quietas y juntas tienen que dar el mismo dibujo.

En un mensaje, en la lista de Toques y en el perfil se mueven dos veces al aparecer; en el selector, mientras está abierto, una atrás de la otra. Con movimiento reducido quedan quietas.

## Cómo se cargan

La app las baja todas al abrirse (`preloadReactions`) y quedan guardadas un año, así aparecen al toque. La dirección lleva una versión que sale del contenido de la carpeta (`?v=…`): si cambiás un dibujo, cambia sola y se baja el nuevo. Usá siempre `reactionSrc()`, no la ruta a mano.

## Las de Año Nuevo

Se ofrecen solo el 31 de diciembre y el 1 de enero (hora de Argentina), en una fila aparte, y solo para mensajes. Después se siguen viendo donde quedaron y se pueden sacar.

| Clave | Nombre | Qué hace |
|---|---|---|
| `brindis` | Brindis | Las copas se separan, chocan y saltan chispas |
| `destape` | Destape | La botella tiembla y salta el corcho |
| `fuegos` | Fuegos artificiales | Se abre uno grande y después uno chico |
| `doce` | Las doce | La aguja llega a las 12 y el reloj suena |

`chispa` y `gotas` se retiraron el 16/12/2026 (votación #346): no se pueden elegir, pero se siguen viendo donde ya estaban.

## Estilos explorados

![](estilos.png)

## Propuesta de sistema (idea para seguir)

Usar la forma del mate culo como base de toda la iconografía: navegación, acciones y extras.

![](propuesta-sistema.jpg)
