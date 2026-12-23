#!/usr/bin/env bash
# Publica un commit en el entorno de prueba. Corre en la máquina, como root: lo llama el documento «Publicar» de
# deploy/staging/aws.yml. Si la versión nueva no responde, vuelve a la anterior.
# Uso: IMAGENES=bucket staging-receive.sh <sha> [conservar|reiniciar]
set -euo pipefail

sha=${1:-}
datos=${2:-conservar}
if [[ ! $sha =~ ^[a-f0-9]{40}$ ]]; then
  echo 'Se esperaba el SHA completo del commit.' >&2
  exit 1
fi
if [[ $datos != conservar && $datos != reiniciar ]]; then
  echo 'Los datos se pueden conservar o reiniciar.' >&2
  exit 1
fi
: "${IMAGENES:?Falta el bucket de las imágenes}"

dir=${QULE_STAGING_DIR:-/opt/qule-staging}
image="qule-staging:$sha"
app=qule-staging
previous=qule-staging-previous
previous_image=
umask 077
mkdir -p "$dir"

# También protege contra ejecuciones simultáneas fuera de GitHub Actions.
exec 9>"$dir/publicar.lock"
flock -n 9 || { echo 'Ya hay otra publicación en curso.' >&2; exit 1; }

existe() { docker container inspect "$1" >/dev/null 2>&1; }
parametro() { aws ssm get-parameter --with-decryption --name "/qule-staging/$1" --query Parameter.Value --output text; }

host=$(parametro host)
tunel=$(parametro tunel)
clave_cuentas=$(parametro clave-cuentas)
# Dos formas de llegar a la app, según de quién sea la clave. Las dos pisan siempre el encabezado con la IP de quien entra.
if [[ $tunel == tskey-auth-* ]]; then
  via=tailscale ip_header=x-forwarded-for
else
  via=cloudflare ip_header=cf-connecting-ip
fi
if [[ $host == *qule* ]]; then
  echo 'El dominio del entorno de prueba no puede llevar "qule".' >&2
  exit 1
fi

aws s3 cp --no-progress "s3://$IMAGENES/$sha.tar.gz" - | docker load
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/arm64

# Las claves se crean acá la primera vez y no salen de la máquina. Ninguna es de producción.
if [[ ! -f $dir/claves.env ]]; then
  vapid=$(docker run --rm "$image" node --input-type=module -e \
    "import webpush from 'web-push'; const k = webpush.generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey + '\nVAPID_PRIVATE_KEY=' + k.privateKey)")
  {
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)"
    echo "DATA_KEY=$(openssl rand -base64 32)"
    echo "$vapid"
  } > "$dir/claves.env.nuevo"
  mv "$dir/claves.env.nuevo" "$dir/claves.env"
fi
clave_base=$(sed -n 's/^POSTGRES_PASSWORD=//p' "$dir/claves.env")

# WORKERS=1 porque la máquina es chica. Sin SMTP_URL no sale ningún mail, así que las cuentas nuevas quedan esperando
# la confirmación: se entra con las cuentas de prueba.
{
  grep -v '^POSTGRES_PASSWORD=' "$dir/claves.env"
  echo "APP_URL=https://$host"
  echo "DATABASE_URL=postgres://qule:$clave_base@qule-staging-db:5432/qule"
  echo "CLIENT_IP_HEADER=$ip_header"
  echo 'WORKERS=1'
  echo 'ADMIN_USER_IDS=prueba-001'
  echo 'GROUP_PHOTO_PILOT_IDS=prueba-grupo-50'
  echo 'GROUP_AUDIO_PILOT_IDS=prueba-grupo-50'
} > "$dir/app.env"
{ echo 'ENTORNO=prueba'; echo "SEED_PASSWORD=$clave_cuentas"; } > "$dir/datos.env"
if [[ $via == tailscale ]]; then
  # Tailscale reemplaza TS_CERT_DOMAIN por la dirección propia, así que acá va tal cual
  mkdir -p "$dir/tunel"
  cat > "$dir/tunel/serve.json" <<'FIN'
{
  "TCP": { "443": { "HTTPS": true } },
  "Web": { "${TS_CERT_DOMAIN}:443": { "Handlers": { "/": { "Proxy": "http://qule-staging:3001" } } } },
  "AllowFunnel": { "${TS_CERT_DOMAIN}:443": true }
}
FIN
  {
    echo "TS_AUTHKEY=$tunel"
    echo "TS_HOSTNAME=${host%%.*}"
    echo 'TS_AUTH_ONCE=true' # la clave se usa una sola vez: después vale lo guardado en el volumen
    echo 'TS_STATE_DIR=/var/lib/tailscale'
    echo 'TS_SERVE_CONFIG=/config/serve.json'
  } > "$dir/tunel.env"
else
  echo "TUNNEL_TOKEN=$tunel" > "$dir/tunel.env"
fi

docker network inspect qule-staging >/dev/null 2>&1 || docker network create qule-staging
if ! existe qule-staging-db; then
  datos=reiniciar # base nueva: sin los datos de prueba no hay con qué entrar
  docker run -d --name qule-staging-db --restart unless-stopped --network qule-staging --memory=512m \
    -e POSTGRES_USER=qule -e POSTGRES_DB=qule --env-file <(grep '^POSTGRES_PASSWORD=' "$dir/claves.env") \
    --mount type=volume,source=qule-staging-pg,target=/var/lib/postgresql/data \
    postgres:17-alpine
fi
for _ in {1..30}; do
  docker exec qule-staging-db pg_isready -q -h 127.0.0.1 -U qule && break
  sleep 2
done

if existe "$previous"; then
  echo "Revisá el contenedor $previous antes de volver a desplegar." >&2
  exit 1
fi
if existe "$app"; then
  previous_image=$(docker container inspect --format '{{.Config.Image}}' "$app")
  docker stop "$app"
  docker rename "$app" "$previous"
fi
docker rm -f qule-staging-fotos >/dev/null 2>&1 || true

opciones=(--network qule-staging --cap-drop ALL --security-opt no-new-privileges --user 1000:1000
  --env-file "$dir/app.env" --mount type=volume,source=qule-staging-data,target=/data)

cargar_datos() {
  [[ $datos == conservar ]] ||
    docker run --rm "${opciones[@]}" --env-file "$dir/datos.env" "$image" node --import tsx src/seed/seed.ts --borrar-todo
}
responde() {
  for _ in {1..45}; do
    docker exec "$app" node -e "fetch('http://127.0.0.1:3001/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" && return 0
    sleep 2
  done
  return 1
}

if cargar_datos &&
  docker run -d --name "$app" --restart unless-stopped --memory=1g "${opciones[@]}" "$image" &&
  responde; then
  if existe "$previous"; then docker rm "$previous"; fi
  docker run -d --name qule-staging-fotos --restart unless-stopped --cpus=0.5 --memory=512m "${opciones[@]}" \
    "$image" node --import tsx src/explicitWorker.ts

  # El túnel se conecta desde adentro hacia afuera: por eso no hay ningún puerto abierto
  docker rm -f qule-staging-tunel >/dev/null 2>&1 || true
  tunel_opciones=(-d --name qule-staging-tunel --restart unless-stopped --network qule-staging --memory=256m
    --cap-drop ALL --security-opt no-new-privileges --env-file "$dir/tunel.env")
  if [[ $via == tailscale ]]; then
    docker run "${tunel_opciones[@]}" --mount type=volume,source=qule-staging-tunel,target=/var/lib/tailscale \
      --mount "type=bind,source=$dir/tunel,target=/config,readonly" tailscale/tailscale:stable
  else
    docker run "${tunel_opciones[@]}" cloudflare/cloudflared:latest tunnel --no-autoupdate run
  fi
  # La primera vez, la dirección puede tardar unos minutos en andar: se avisa, pero no se da por fallida la publicación
  if ! curl -fsS -o /dev/null --max-time 10 --retry 9 --retry-delay 5 --retry-all-errors "https://$host/" 2>/dev/null; then
    echo "La app anda, pero https://$host todavía no responde. Últimas líneas del túnel:" >&2
    docker logs --tail 15 qule-staging-tunel 2>&1 | sed -E 's/tskey-[A-Za-z0-9-]+/tskey-…/g' >&2 || true
  fi

  # Limpiá solo las etiquetas por commit de staging, sin forzar la eliminación.
  if tags=$(docker image ls qule-staging --format '{{.Tag}}'); then
    while IFS= read -r tag; do
      [[ $tag =~ ^[a-f0-9]{40}$ ]] || continue
      old_image="qule-staging:$tag"
      [[ $old_image != "$image" && $old_image != "$previous_image" ]] || continue
      docker image rm "$old_image" || echo "Quedó pendiente limpiar $old_image." >&2
    done <<< "$tags"
  else
    echo 'No se pudieron listar las imágenes viejas de staging.' >&2
  fi
  echo "Publicado $sha (datos: $datos)."
else
  echo 'La versión nueva no arrancó. Últimas líneas:' >&2
  docker logs --tail 40 "$app" >&2 || true
  docker rm -f "$app" || true
  if existe "$previous"; then
    docker rename "$previous" "$app"
    docker start "$app"
    echo 'Quedó andando la versión anterior.' >&2
  fi
  if [[ $image != "$previous_image" ]]; then
    docker image rm "$image" || echo "Quedó pendiente limpiar $image." >&2
  fi
  exit 1
fi
