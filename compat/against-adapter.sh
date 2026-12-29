#!/usr/bin/env bash
# All of compat.yml's `stashflow` job that needs no real Stash, in one command so that it can run
# while one is seeded: StashFlow's build, the adapter served and recorded, and StashFlow's test of it.
# It leaves the checkout built, for the same test against Stash.
#
#   MODELS_KEPT=true|<else> compat/against-adapter.sh <StashFlow checkout>
#
# MODELS_KEPT: the checkout has its generated models already, from the cache.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
checkout="${1:?StashFlow checkout}"
(
  cd "$checkout"
  flutter pub get
  [ "${MODELS_KEPT:-}" = true ] || dart run build_runner build
)
compat/serve.sh 8790
compat/record.sh 8795 http://127.0.0.1:8790/stash "$PWD/compat/adapter.jsonl"
STASH_SECRET=compat compat/run-stashflow.sh "$checkout" http://127.0.0.1:8795 bearer
