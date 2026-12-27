# Letras

Las sirve qule.ar, no Google: así no se le pide nada a otro servidor al abrir la app, y nadie más recibe la IP de quien entra.

| Archivo | Letra | Para qué |
|---|---|---|
| `inter-latin.woff2`, `inter-latin-ext.woff2` | [Inter](https://github.com/rsms/inter) | Todo el texto |
| `bricolage-grotesque-latin.woff2`, `bricolage-grotesque-latin-ext.woff2` | [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) | Logo en texto y títulos |

Son las versiones que publica Google Fonts, bajadas el 26/12/2026 y sin modificar. Cada archivo trae todos los pesos. Los `latin-ext` se bajan solo si hace falta una letra de otro idioma, como la ł.

Las dos tienen licencia [SIL Open Font License 1.1](https://openfontlicense.org), que permite usarlas y distribuirlas. Copyright de The Inter Project Authors y The Bricolage Grotesque Project Authors.

Para cambiar una letra: el archivo va acá, y los datos en `apps/web/src/fonts.css` y en `fonts` de `packages/brand/src/index.ts`.
