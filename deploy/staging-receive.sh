#!/usr/bin/env bash
set -euo pipefail

sha=${1:-}
if [[ ! $sha =~ ^[a-f0-9]{40}$ ]]; then
  echo 'Se esperaba el SHA completo del commit.' >&2
  exit 1
fi

image="qule-staging:$sha"
app=qule-staging
previous=qule-staging-previous
previous_image=

# También protege contra ejecuciones simultáneas fuera de GitHub Actions.
exec 9>/run/lock/qule-staging-deploy.lock
flock -n 9
docker load
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/arm64

if docker container inspect "$previous" >/dev/null 2>&1; then
  echo "Revisá el contenedor $previous antes de volver a desplegar." >&2
  exit 1
fi

if docker container inspect "$app" >/dev/null 2>&1; then
  previous_image=$(docker container inspect --format '{{.Config.Image}}' "$app")
  docker stop "$app"
  docker rename "$app" "$previous"
fi

if docker run -d --name "$app" --restart unless-stopped --network qule-staging \
  --cap-drop ALL --security-opt no-new-privileges --user 1000:1000 \
  --env-file /opt/qule-staging/app.env \
  --mount type=volume,source=qule-staging-data,target=/data \
  -p 127.0.0.1:3010:3001 "$image" &&
  curl --fail --silent --show-error --output /dev/null \
    --retry 24 --retry-all-errors --retry-delay 2 --max-time 3 \
    --resolve staging.qule.ar:443:127.0.0.1 https://staging.qule.ar/; then
  if docker container inspect "$previous" >/dev/null 2>&1; then
    docker rm "$previous"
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
else
  echo 'La app no respondió por HTTPS. Revisá los logs del VPS.' >&2
  docker rm -f "$app" || true
  if docker container inspect "$previous" >/dev/null 2>&1; then
    docker rename "$previous" "$app"
    docker start "$app"
  fi
  if [[ $image != "$previous_image" ]]; then
    docker image rm "$image" || echo "Quedó pendiente limpiar $image." >&2
  fi
  exit 1
fi
