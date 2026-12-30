# Placas para las redes

Arma las placas de qule.ar para X, Instagram, TikTok e historias, todas con la misma estética. Los textos van en un JSON: no hace falta tocar HTML ni un programa de diseño.

## Cómo se usa

La primera vez, con el repo instalado (`npm install`), bajá el navegador que saca las capturas:

```bash
npx playwright install chromium
```

Después:

1. Copiá un ejemplo de [`ejemplos/`](ejemplos) y cambiale los textos. `tanda.json` sirve para contar novedades y `wrapped-2026.json`, para anunciar resultados.
2. Generá las placas:

   ```bash
   npm run placas -- mi-tanda.json
   ```

3. Miralas en `placas/mi-tanda/`, que git ignora:
   - `4x5/`: para X e Instagram (1080 × 1350).
   - `9x16/`: para TikTok e historias (1080 × 1920), con aire arriba y abajo para los botones.
   - `hoja.png`: todas juntas, para revisarlas de un vistazo.
   - `alt.md`: los textos alternativos, para pegar al subirlas.

Los títulos se achican solos hasta entrar. Si algo no entra o falta un dato, el script dice qué placa es y termina con error.

## El JSON

`etiqueta` es el cartelito de arriba a la derecha, el mismo para todas. Cada placa puede tener la suya. En `placas` va una por cada imagen:

| Campo | Para qué |
|---|---|
| `nombre` | Nombre del archivo, en minúsculas y con guiones. Obligatorio. |
| `tipo` | `portada`, `destacado`, `novedad` o `lista`. Obligatorio. |
| `alt` | Lo que dice la placa, para quien no ve la imagen. Obligatorio. |
| `etiqueta` | Cambia el cartelito en esa placa. |
| `pie` | Texto de abajo a la derecha. Si no va, dice "qule.ar". |
| `suelta` | `true` saca los puntitos del carrusel, para publicarla sola. |

| Tipo | Para qué | Campos propios |
|---|---|---|
| `portada` | La primera del carrusel | `titulo`, `bajada`, `dibujo`, `fondo` (texto gigante de fondo, corto) |
| `destacado` | Un nombre bien grande: una ganadora, un número, una fecha | `categoria`, `chip`, `items` (uno o dos, con `nombre` y `detalle`), `dibujo` |
| `novedad` | Explicar una función nueva | `titulo`, `bajada`, `dibujo`, `datos` (dos, con `categoria`, `nombre` y `detalle`) |
| `lista` | Varias cosas juntas | `titulo`, `filas` (hasta seis, con `categoria`, `nombre`, `detalle` y `dibujo`) |

En los textos, `*así*` va con el degradé de la marca, `**así**` va en negrita y `\n` corta la línea.

## Dibujos

- Los de esta carpeta: `bola`, `bondi`, `copa` (dice "Wrapped"), `corona`, `estrella`, `nota` y `vinilos`.
- Las reacciones de la app, por su nombre: `fuego`, `corazon`, `durazno`, `ojitos`, `rayo`… Están en [`apps/web/public/reacciones`](../../apps/web/public/reacciones).

Para sumar uno, guardá el SVG en [`dibujos/`](dibujos). Que siga el estilo: formas simples con el degradé, detalles en crema (`#f7ead9`) y en negro (`#1a0d08`), sin `<style>` y sin imágenes de afuera.

## Antes de publicar

- Voseo, frases cortas y sin emojis. Una idea por placa.
- Sin fotos de personas reales, ni nombres, perfiles o mensajes de gente de la app. Si hace falta un ejemplo, inventalo.
- Los números de uso (cuántas personas votaron, entraron o escribieron) se publican solo si el equipo lo acordó.
- En una votación, contá quién ganó. No hace falta mostrar a quien salió último.
- X permite hasta cuatro imágenes por tweet. En el primero va la que se entienda sola.
- Pegá el texto alternativo de cada placa.
- Cerrá el texto del posteo con "Solo para mayores de 18" en Instagram y TikTok.

Los colores, las letras y el nombre salen de [`packages/brand`](../../packages/brand/src/index.ts): si cambia la marca, cambian las placas. La guía general es [LOOK.md](../../docs/LOOK.md).
