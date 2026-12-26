# Checklist de staging

Probá la versión integrada que se propone desplegar, con una cuenta y fotos de prueba. `npm run check` y una prueba aislada del conversor no reemplazan el recorrido en el teléfono.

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

## Datos de prueba

`npm run seed --workspace api` llena la base con 100 personas inventadas, 5 grupos (de 100, 100, 50, 10 y 2 integrantes), chats, fotos, una encuesta, solicitudes, toques, reportes y un pedido de revisión. Son siempre los mismos, así un error se puede repetir. **No se copia nada de producción**: ni personas, ni mensajes, ni fotos.

```bash
ENTORNO=prueba APP_URL=https://DOMINIO-DE-PRUEBA SEED_PASSWORD=... npm run seed --workspace api
```

- **Se corre desde el repo,** no desde la imagen de Docker: las fotos de prueba no se incluyen en ella. `/deploy-staging` lo hace solo: arma una imagen aparte, con las fotos.
- **Para empezar de cero,** agregá `-- --borrar-todo`. Borra también las cuentas y las fotos de quien haya estado probando. Con la base embebida (sin `DATABASE_URL`), pará la app antes.
- **Frenos:** no corre sin `ENTORNO=prueba`, ni con `APP_URL` en `qule.ar`, ni en una base con más de 1000 cuentas que no sean de prueba. Todo eso se revisa antes de las migraciones. No pongas nunca `ENTORNO` en el servidor de producción.
- **`SEED_PASSWORD`** es la contraseña de todas las cuentas de prueba. Elegí una propia, de 12 caracteres o más, y no la subas al repo.

| Cuenta | Para probar |
|---|---|
| `cuenta001@prueba.example` | Dueña de los grupos y moderación. Para la administración general, poné `ADMIN_USER_IDS=prueba-001` |
| `cuenta002@prueba.example` | Moderación con permisos chicos |
| `cuenta003@prueba.example` | El uso común: chats, toques, favoritos, álbum privado y una invitación |
| `cuenta004@prueba.example` | Suspendida, con un pedido de revisión |
| `cuenta005@prueba.example` | Con tres reportes abiertos |
| `cuenta006@prueba.example` | En incógnito: no tiene que aparecer en Gente |
| `cuenta007@prueba.example` | Sin foto, ubicación ni datos |
| `cuenta020` a `cuenta023` | Desnudos (esculturas). Las tres primeras, marcadas por moderación; la última, con un aviso por resolver |
| `cuenta030` a `cuenta032` | Fotos hechas o retocadas con IA, detectadas por sus metadatos |

Para las fotos en grupos, poné `GROUP_PHOTO_PILOT_IDS=prueba-grupo-50`. Las imágenes son obras de museos con licencia libre: ver [los créditos](../apps/api/src/seed/fotos/README.md).

**Lo que estos datos no prueban:** el modelo de fotos explícitas no reconoce esculturas, así que para probarlo hay que subir una foto. Tampoco sirven para medir la carga: en producción hay muchísimas más cuentas.

## Horario

Está prendido de lunes a viernes de 18 a 21, hora argentina. Fuera de hora, la dirección no responde; con un dominio en Cloudflare se puede poner un cartel con la cuenta regresiva. Para probar en otro momento, abrí un issue con la plantilla **Pedir el entorno de prueba**: alguien del equipo comenta `/prender` y se prende solo, 3 horas como máximo.

El horario está en `deploy/staging/horario.mjs` (cartel y pedidos) y en `deploy/staging/aws.yml` (la máquina). `npm run test:staging` controla que coincidan.

## Desplegar un PR abierto

Comentá `/deploy-staging` en el PR. Lo pueden pedir las cuentas de la lista, también si el PR es un borrador. Tiene que ser de este mismo repo: por ahora no se publican los que vienen de un fork, porque el código se construye antes de que alguien apruebe. GitHub Actions construye el commit que lee al procesar el comentario, prende la máquina si hace falta y lo publica. El entorno es compartido: queda lo último que se publicó.

- El PR tiene que estar al día con `main`: los datos de prueba se cargan con lo que trae ese commit.
- `/deploy-staging` conserva la base. `/deploy-staging reiniciar` la borra y carga de nuevo los datos de prueba.
- Si la versión nueva no arranca, vuelve la anterior. Las migraciones no se revierten: si un PR cambia el esquema, el siguiente conviene publicarlo con `reiniciar`.
- Si se publica fuera de hora, la máquina se apaga sola a las 4 horas.
- Para volver a intentar, dejá un comentario nuevo. Las reejecuciones desde Actions no despliegan.

## Configuración inicial

Todo sale de `deploy/staging/aws.yml`: una máquina sin puertos abiertos, su horario, y los permisos para que GitHub publique sin claves guardadas.

1. **Dirección.** Que no diga `qule`. Hay dos formas:
   - **Tailscale, gratis y sin dominio.** Con una cuenta usada solo para esto, en **DNS** activá MagicDNS y HTTPS, y en **Access controls** agregá el permiso de Funnel (`"nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]`). En **Settings → Keys** creá una clave de un solo uso, no efímera, que empieza con `tskey-auth-`. La dirección es `prueba.` seguido del nombre de la red (`tail1234.ts.net`). Después de la primera publicación, desactivá el vencimiento de la máquina `prueba` (**Disable key expiry**). Si volvés a crear el entorno, borrá antes esa máquina: si no, la nueva se llama `prueba-1`.
   - **Un dominio en Cloudflare.** En Zero Trust, creá un túnel que lleve esa dirección a `http://qule-staging:3001` y copiá su token.
2. **AWS.** En CloudFormation, región Ohio (`us-east-2`), creá un stack con `deploy/staging/aws.yml`. Pide el dominio y un mail para el aviso de gasto, y hay que aceptar que crea permisos (IAM). Si la cuenta ya tiene el proveedor de identidad de GitHub, poné `CrearIdentidadDeGitHub` en `no`.
3. **Dos claves**, en Systems Manager, Parameter Store, como `SecureString`: `/qule-staging/tunel` (la clave de Tailscale o el token de Cloudflare) y `/qule-staging/clave-cuentas` (la contraseña de las cuentas de prueba, de 12 caracteres o más).
4. **GitHub.** Creá los entornos `staging` (con las personas que aprueban) y `staging-horario`, los dos solo desde `main`. En las variables del repo cargá:

   | Variable | De dónde sale |
   |---|---|
   | `STAGING_HOST` | El dominio, sin `https` |
   | `STAGING_DEPLOYER_USERS` | Lista JSON de cuentas de GitHub, por ejemplo `["RGabrielR"]` |
   | `STAGING_REGION`, `STAGING_INSTANCIA`, `STAGING_IMAGENES`, `STAGING_DOCUMENTO`, `STAGING_ROL_PUBLICAR`, `STAGING_ROL_PEDIDOS`, `STAGING_ROL_HORARIOS`, `STAGING_HORARIOS` | Las salidas del stack, que tienen el mismo nombre sin guiones |

5. **Cartel** (opcional, solo con un dominio en Cloudflare). Copiá `deploy/staging/wrangler.example.toml`, completalo y publicalo con `npx wrangler deploy`. Para que muestre también los pedidos, cargá `STAGING_CF_CUENTA`, `STAGING_CF_AGENDA` y el secreto `STAGING_CARTEL_TOKEN`.

Para borrar todo, vaciá el bucket y eliminá el stack.
