# Reacciones

Los íconos de los toques y de las reacciones a mensajes. Están dibujados en el mismo mundo que el logo (el mate culo):
el degradé de amarillo a magenta, el crema de la bombilla y la raya negra como detalle.

Los que usa la app están en `apps/web/public/reacciones/` (estilo 1, Degradé). El botón de toque sin usar es el rayo en contorno (`toque.svg`).

| Clave | Nombre | Para qué |
|---|---|---|
| `hola` | Hola | Un mate recién cebado, con humito: el saludo |
| `fuego` | Fuego | Estás que ardés |
| `rayo` | Rayo | Me electrizaste |
| `lengua` | Lengua | Con ganas, en tono pícaro |
| `ojitos` | Te miro | Te estoy mirando |
| `ganas` | Con ganas | El diablito |
| `durazno` | Durazno | El culito de la marca: un piropo directo |
| `corazon` | Corazón | Me gustás (dibujo de Shodric) |
| `enamorado` | Enamorado | Me encantaste |
| `risa` | Jaja | Me hiciste reír. Solo para mensajes: no se manda como toque |

## Las de Año Nuevo

Se ofrecen solo el 31 de diciembre y el 1 de enero (hora de Argentina), en una fila aparte, y solo para mensajes. Después se siguen viendo donde quedaron y se pueden sacar.

| Clave | Nombre | Qué hace |
|---|---|---|
| `brindis` | Brindis | Las copas se separan, chocan y saltan chispas |
| `destape` | Destape | La botella tiembla y salta el corcho |
| `fuegos` | Fuegos artificiales | Se abre uno grande y después uno chico |
| `doce` | Las doce | La aguja llega a las 12 y el reloj suena |

Son animadas. Cada archivo tiene el dibujo entero, separado en piezas (`<g id="…">`), y `brindis.svg#izquierda` muestra solo esa: así se mueven por separado desde `styles.css` con un solo archivo. En un mensaje se mueven dos veces al aparecer; en el selector, mientras está abierto. Con movimiento reducido quedan quietas.

`chispa` y `gotas` se retiraron el 16/12/2026 (votación #346): no se pueden elegir, pero se siguen viendo donde ya estaban.

## Estilos explorados

![](estilos.png)

## Propuesta de sistema (idea para seguir)

Usar la forma del mate culo como base de toda la iconografía: navegación, acciones y extras.

![](propuesta-sistema.jpg)
