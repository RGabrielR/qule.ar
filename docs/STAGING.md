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

- **Se corre desde el repo,** no desde la imagen de Docker: las fotos de prueba no se incluyen en ella.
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

## Desplegar un PR abierto

Comentá `/deploy-staging` en el PR. Cualquier cuenta autorizada puede pedirlo en cualquier PR abierto, incluso si es un borrador o viene de un fork. GitHub Actions construye el commit que lee al procesar el comentario y lo despliega a `https://staging.qule.ar`. El resumen de la ejecución identifica el PR y el commit. Staging es compartido entre todos los PRs. Para volver a intentar un despliegue, dejá un comentario nuevo. Las reejecuciones desde Actions no despliegan.

### Configuración inicial

1. En el repo principal, creá la variable de Actions `STAGING_DEPLOYER_USERS` con un array JSON de nombres de usuario de GitHub, por ejemplo `["edmundoguillot"]`. Si alguien cambia su nombre de usuario, actualizá la lista. La lista controla el despliegue y no cambia los permisos de los PRs.
2. Creá el entorno de GitHub `staging` y habilitá despliegues únicamente desde la rama `main`. En ese entorno configurá `STAGING_SSH_KEY` como secreto con una clave dedicada, y `STAGING_SSH_HOST` y `STAGING_SSH_KNOWN_HOSTS` como variables. Para la última, comprobá la clave pública del servidor desde una sesión SSH de confianza y guardá la línea con el host y esa clave en formato `known_hosts`.
3. En el VPS, seguí las secciones de DNS, Postgres y nginx de la [guía de despliegue](DEPLOY.md). Usá `staging.qule.ar` para nginx y el certificado, una red Docker `qule-staging` y una base con sus propios datos y credenciales. Creá `/opt/qule-staging/app.env` con permisos `600`, dueño `root` y `APP_URL=https://staging.qule.ar`. Reservá el volumen `qule-staging-data` para archivos de prueba. La app escucha en `127.0.0.1:3010`.
4. Instalá `deploy/staging-receive.sh` desde `main` como `/usr/local/sbin/qule-staging-receive`, con dueño `root` y modo `755`. Creá el usuario `qule-deploy` con contraseña bloqueada, sin acceso al grupo `docker` y con un shell que permita el comando forzado. En su archivo `authorized_keys`, agregá la clave de Actions con este prefijo. Usá `visudo` para darle permiso de ejecutar únicamente ese script como root sin pedir contraseña.

   ```text
   restrict,command="/usr/bin/sudo -n /usr/local/sbin/qule-staging-receive \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 CLAVE_PUBLICA
   ```

   ```sudoers
   qule-deploy ALL=(root) NOPASSWD: /usr/local/sbin/qule-staging-receive
   ```

Probá un comentario desde una cuenta autorizada y otro desde una cuenta fuera de la lista. Si el contenedor nuevo falla la prueba por HTTPS, el script intenta volver a arrancar el anterior. Las migraciones de la base no se revierten automáticamente. Acordá con el equipo cuándo desplegar PRs que cambien el esquema o necesiten reiniciar los datos de prueba.

Después de un despliegue exitoso, el VPS conserva la imagen activa y, si había un contenedor activo antes del cambio, su imagen. La limpieza se limita a etiquetas por commit de `qule-staging`.
