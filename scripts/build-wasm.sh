#!/usr/bin/env bash
# Собирает wasm-ядро из репозитория sched и кладёт его в public/sched_core.wasm.
#
# Путь к репозиторию sched можно задать переменной SCHED_DIR (по умолчанию — соседний каталог ../sched).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCHED_DIR="${SCHED_DIR:-$REPO_ROOT/../sched}"
TARGET="wasm32-unknown-unknown"

if [ ! -d "$SCHED_DIR" ]; then
  echo "не найден каталог репозитория sched: $SCHED_DIR (задайте SCHED_DIR)" >&2
  exit 1
fi

rustup target add "$TARGET" >/dev/null 2>&1 || true
cargo build --release -p sched-wasm --target "$TARGET" --manifest-path "$SCHED_DIR/Cargo.toml"

mkdir -p "$REPO_ROOT/public"
cp "$SCHED_DIR/target/$TARGET/release/sched_wasm.wasm" "$REPO_ROOT/public/sched_core.wasm"
echo "wasm -> public/sched_core.wasm ($(wc -c < "$REPO_ROOT/public/sched_core.wasm") байт)"
