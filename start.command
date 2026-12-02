#!/bin/zsh
set -e

# Ensure Homebrew & usr/local Node binaries are in PATH when double-clicked from macOS Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================================"
echo "  🎯 IELTS-Sniper V2 · 雅思脱产冲刺自适应作战系统"
echo "========================================================"

# Self-heal native SQLite addon if Node version was upgraded
if ! node -e "require('better-sqlite3')" >/dev/null 2>&1; then
  echo "⚙️  检测到 Node 版本变更，正在自动重编译本地 SQLite 引擎..."
  npm rebuild better-sqlite3 --foreground-scripts
fi

# Build production bundle if missing
if [ ! -d ".next" ]; then
  echo "📦 首次运行正在构建生产级加速包..."
  npm run build
fi

# If already running on 127.0.0.1:3000, simply open browser
if curl -sSf "http://127.0.0.1:3000/api/settings" >/dev/null 2>&1; then
  echo "✅ 服务已在 http://127.0.0.1:3000 运行中，正在打开浏览器..."
  open "http://127.0.0.1:3000"
  exit 0
fi

echo "🚀 正在启动本地安全回环服务: http://127.0.0.1:3000 ..."
(
  for i in {1..30}; do
    if curl -sSf "http://127.0.0.1:3000/api/settings" >/dev/null 2>&1; then
      open "http://127.0.0.1:3000"
      exit 0
    fi
    sleep 0.5
  done
) &

exec npx next start -H 127.0.0.1 -p 3000
