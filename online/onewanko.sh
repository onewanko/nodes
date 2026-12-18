#!/usr/bin/env bash
# Everything that the owner needs on the server. Type: sudo onewanko help
set -euo pipefail

PLACE="${PLACE:-/srv/onewanko}"
export PLACE

say() { printf '%s\n' "$*"; }
stop_with() { printf '%s\n' "$*" >&2; exit 1; }
compose() { docker compose -f "$PLACE/code/online/compose.yml" "$@"; }
# One command with the same settings and folders as the network, beside it.
tool() { compose run --rm --no-deps -T "$@"; }
has_image() { docker image inspect "$1" >/dev/null 2>&1; }

help() {
  cat <<'T'
  sudo onewanko start             start everything (after a restart of the server it starts by itself)
  sudo onewanko stop              stop everything
  sudo onewanko check             is everything running, also seen from outside?
  sudo onewanko log               the last messages
  sudo onewanko update <file>     a new version. It goes back by itself when the new one doesn't run
  sudo onewanko back              back to the version before
  sudo onewanko copy              make an encrypted copy now
  sudo onewanko copies            which copies are there?
  sudo onewanko keys              once: the private keys, in four files for four places
  sudo onewanko restore <recovery key> <copy> [<copies with keys>]
T
}

# The folders that stay. Only the network itself may read its data.
folders() {
  mkdir -p "$PLACE"/{settings/secrets,settings/worlds,data,copies,docs,web,certificates,restored}
  chown -R 1000:1000 "$PLACE"/{settings,data,copies,web,restored}
  chmod 711 "$PLACE"
  chmod 700 "$PLACE"/{settings/secrets,data,copies,certificates,restored}
}
put_beside() { # the documentation and the games that came in the same file
  if [ -d "$1/docs" ]; then rm -rf "$PLACE/docs.new"; cp -r "$1/docs" "$PLACE/docs.new"; find "$PLACE/docs" -mindepth 1 -delete; cp -r "$PLACE/docs.new/." "$PLACE/docs/"; rm -rf "$PLACE/docs.new"; fi
  if [ -d "$1/worlds" ]; then cp -r "$1/worlds/." "$PLACE/settings/worlds/"; chown -R 1000:1000 "$PLACE/settings/worlds"; fi
}
unpack() { # gives the folder with the new version
  local to="$PLACE/arrived"
  [ -f "$1" ] || stop_with "There is no file $1."
  rm -rf "$to"; mkdir -p "$to"
  tar -xzf "$1" -C "$to" --strip-components=1 --no-same-owner
  [ -f "$to/code/online/compose.yml" ] || stop_with "That is not a file of Onewanko."
}

first() { # only once, see README.md
  [ ! -e "$PLACE/code" ] || stop_with "Onewanko is already here. For a new version: sudo onewanko update <file>"
  command -v docker >/dev/null || stop_with "Docker isn't installed yet. See step 3 of the guide."
  folders
  unpack "$1"
  mv "$PLACE/arrived/code" "$PLACE/code"
  put_beside "$PLACE/arrived"; rm -rf "$PLACE/arrived"
  [ -f "$PLACE/settings/online.json" ] || cp "$PLACE/code/online/online.example.json" "$PLACE/settings/online.json"
  chown 1000:1000 "$PLACE/settings/online.json"
  printf '#!/bin/sh\nexec bash "%s/code/online/onewanko.sh" "$@"\n' "$PLACE" > "${COMMAND:-/usr/local/bin/onewanko}"
  chmod 755 "${COMMAND:-/usr/local/bin/onewanko}"
  say "Ready. Now put your own addresses in $PLACE/settings/online.json, and then type: sudo onewanko start"
}

wait_good() { # a minute and a half
  local i
  for i in $(seq 1 "${TRIES:-18}"); do
    sleep "${PAUSE:-5}"
    if compose exec -T nodes node online/check.mjs --short >/dev/null 2>&1; then return 0; fi
  done
  return 1
}
start() {
  has_image onewanko-nodes:now || compose build
  if ! compose up -d; then compose logs --no-log-prefix --tail 20 prepare || true; stop_with "It didn't start. What has to be changed is above."; fi
  if wait_good; then say "Everything runs."; else say "Not everything runs yet:"; check || true; return 1; fi
}
check() { compose exec -T nodes node online/check.mjs --outside; }

update() {
  [ $# -eq 1 ] || stop_with "Like this: sudo onewanko update onewanko.tar.gz"
  unpack "$1"
  say "1. First a copy of everything."
  tool nodes node online/backup.mjs make || say "   There is no copy. The update goes on, because it doesn't change your data."
  say "2. Building the new version. The old one keeps running."
  docker build -q -t onewanko-nodes:new -f "$PLACE/arrived/code/online/Dockerfile" "$PLACE/arrived/code" >/dev/null
  docker run --rm --network none -e ONLINE=/place/settings/online.json -e SECRETS=/place/settings/secrets -e WORLDS=/place/settings/worlds -v "$PLACE/settings:/place/settings:ro" onewanko-nodes:new node online/caddy.mjs >/dev/null || stop_with "The new version doesn't understand your settings. Nothing was changed."
  say "3. Changing over. Players come back by themselves after a few seconds."
  if has_image onewanko-nodes:now; then docker tag onewanko-nodes:now onewanko-nodes:before; fi
  rm -rf "$PLACE/code.before"; mv "$PLACE/code" "$PLACE/code.before"; mv "$PLACE/arrived/code" "$PLACE/code"
  docker tag onewanko-nodes:new onewanko-nodes:now
  put_beside "$PLACE/arrived"; rm -rf "$PLACE/arrived"
  if compose up -d && wait_good; then say "The new version runs."; else say "The new version doesn't run well. Going back to the one before."; back; return 1; fi
}
back() {
  [ -d "$PLACE/code.before" ] && has_image onewanko-nodes:before || stop_with "There is no version before this one."
  docker tag onewanko-nodes:now onewanko-nodes:new
  docker tag onewanko-nodes:before onewanko-nodes:now
  docker tag onewanko-nodes:new onewanko-nodes:before
  mv "$PLACE/code" "$PLACE/code.swap"; mv "$PLACE/code.before" "$PLACE/code"; mv "$PLACE/code.swap" "$PLACE/code.before"
  compose up -d
  if wait_good; then say "The version before runs again."; else say "That one doesn't run well either. See: sudo onewanko log"; return 1; fi
}

restore() {
  [ $# -ge 2 ] || stop_with "Like this: sudo onewanko restore my.recovery.json onewanko-….copy keys-service.copy keys-holder-1.copy keys-holder-2.copy keys-holder-3.copy"
  local names=() f old
  rm -rf "$PLACE/restored"; mkdir -p "$PLACE/restored/from"
  for f in "$@"; do [ -f "$f" ] || stop_with "There is no file $f."; cp "$f" "$PLACE/restored/from/"; names+=("/place/restored/from/$(basename "$f")"); done
  chown -R 1000:1000 "$PLACE/restored"; chmod -R go= "$PLACE/restored"
  if ! tool -v "$PLACE/restored:/place/restored" nodes node online/backup.mjs restore "${names[0]}" /place/restored/data "${names[@]:1}"; then rm -rf "$PLACE/restored/from"; stop_with "Nothing was changed."; fi
  rm -rf "$PLACE/restored/from" # the recovery key doesn't stay on the server
  compose down
  old="$PLACE/data.until-$(date +%Y%m%d-%H%M%S)"
  mv "$PLACE/data" "$old"; mv "$PLACE/restored/data" "$PLACE/data"
  say "The data from before is still in $old. Remove it when everything is right."
  start
}

main() {
  local what="${1:-help}"
  [ $# -eq 0 ] || shift
  case "$what" in
    first|update|restore) "$what" "$@" ;;
    start|check|back|help) "$what" ;;
    stop) compose down ;;
    log) compose logs --no-log-prefix --tail 200 nodes web ;;
    copy) tool nodes node online/backup.mjs make ;;
    copies) tool nodes node online/backup.mjs list ;;
    keys) tool nodes node online/backup.mjs keys ;;
    *) help; exit 1 ;;
  esac
}
main "$@"; exit $?
