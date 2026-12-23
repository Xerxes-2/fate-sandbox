#!/usr/bin/env bash
# 启动本机 Web 服务。端口、模型等用环境变量配置，见 README。
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")"

if ! command -v node >/dev/null 2>&1; then
  echo "错误: 需要 Node.js 24 或更高版本。" >&2
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "错误: 依赖尚未安装，请先运行 pnpm install。" >&2
  exit 1
fi

exec node --disable-warning=ExperimentalWarning host/main.ts
