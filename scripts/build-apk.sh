#!/usr/bin/env bash
# 构建 APK：同步前端资源 -> 调 Gradle 打包 -> 复制到 dist/
# 用法：bash scripts/build-apk.sh [debug|release]
set -e

MODE="${1:-debug}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Android/Sdk}}"
GRADLE_BIN="${GRADLE_BIN:-$HOME/Android/tools/gradle-8.7/bin/gradle}"

export ANDROID_SDK_ROOT="$SDK"
export ANDROID_HOME="$SDK"

echo "==> 同步网页资源到 APK"
node "$ROOT/scripts/sync-web.js"

if [ ! -x "$GRADLE_BIN" ] && ! command -v gradle >/dev/null 2>&1; then
  echo "找不到 Gradle，请设置 GRADLE_BIN 指向 gradle 可执行文件" >&2
  exit 1
fi
GRADLE="$(command -v gradle || true)"
[ -n "$GRADLE" ] || GRADLE="$GRADLE_BIN"

echo "==> Gradle: $GRADLE"
if [ "$MODE" = "release" ]; then
  TASK="assembleRelease"
else
  TASK="assembleDebug"
fi

cd "$ROOT/android"
"$GRADLE" --no-daemon "$TASK"

OUT="$ROOT/android/app/build/outputs/apk/$MODE"
APK="$(ls -t "$OUT"/*.apk 2>/dev/null | head -1)"
if [ -z "$APK" ]; then
  echo "没有找到构建产物：$OUT" >&2
  exit 1
fi

mkdir -p "$ROOT/dist"
# 产物名带上 build.gradle 里的 versionName，避免每次手动改名
VERSION="$(grep -o "versionName '[^']*'" "$ROOT/android/app/build.gradle" | head -1 | sed "s/.*'\(.*\)'/\1/")"
[ -n "$VERSION" ] || VERSION="unknown"
TARGET="$ROOT/dist/有余-v$VERSION-$MODE.apk"
cp "$APK" "$TARGET"
echo "==> 完成：dist/有余-v$VERSION-$MODE.apk"
ls -lh "$TARGET"
