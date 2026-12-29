#!/usr/bin/env bash
# Собирает wasm-ядро из репозитория sched и кладёт его в public/sched_core.wasm.
#
# Путь к репозиторию sched можно задать переменной SCHED_DIR (по умолчанию — соседний каталог ../sched).
# Профиль wasm минимизирует размер (opt-level = "z", lto, panic = "abort");
# если в PATH есть wasm-opt (binaryen), дополнительно прогоняем -Oz.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCHED_DIR="${SCHED_DIR:-$REPO_ROOT/../sched}"
TARGET="wasm32-unknown-unknown"

if [ ! -d "$SCHED_DIR" ]; then
  echo "не найден каталог репозитория sched: $SCHED_DIR (задайте SCHED_DIR)" >&2
  exit 1
fi

rustup target add "$TARGET" >/dev/null 2>&1 || true
cargo build --profile wasm -p sched-wasm --target "$TARGET" --manifest-path "$SCHED_DIR/Cargo.toml"

SOURCE="$SCHED_DIR/target/$TARGET/wasm/sched_wasm.wasm"
mkdir -p "$REPO_ROOT/public"
cp "$SOURCE" "$REPO_ROOT/public/sched_core.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  wasm-opt \
    -Oz \
    --strip-debug \
    --strip-producers \
    --enable-bulk-memory \
    --enable-mutable-globals \
    -o "$REPO_ROOT/public/sched_core.wasm" \
    "$REPO_ROOT/public/sched_core.wasm"
else
  echo "wasm-opt не найден — файл чуть больше (npm i -g --prefix ~/.local binaryen)" >&2
fi

echo "wasm -> public/sched_core.wasm ($(wc -c < "$REPO_ROOT/public/sched_core.wasm") байт)"
