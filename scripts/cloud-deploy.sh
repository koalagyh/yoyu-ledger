#!/usr/bin/env bash
# 把 cloudfunctions/ledger 部署到腾讯云开发，并顺手验一次 health。
#
# 用法（二选一）：
#   ENV_ID=your-env-id bash scripts/cloud-deploy.sh
#   ENV_ID=your-env-id TCB_SECRET_ID=xxx TCB_SECRET_KEY=yyy bash scripts/cloud-deploy.sh
#
# 不传密钥时，脚本假定你已经执行过 `npx @cloudbase/cli@3 login`。
# 密钥建议用只授权「云开发 + 云函数」的子账号，别用主账号密钥。

set -euo pipefail
cd "$(dirname "$0")/.."

CLI="npx --yes @cloudbase/cli@3"
ENV_ID="${ENV_ID:-}"

if [ -z "$ENV_ID" ]; then
  echo "缺少 ENV_ID。到云开发控制台「环境」页复制环境 ID（形如 yoyu-3gxxxxxx）后重跑："
  echo "  ENV_ID=xxx bash scripts/cloud-deploy.sh"
  exit 1
fi

echo "==> 1/4 安装云函数依赖"
(cd cloudfunctions/ledger && npm install --omit=dev --no-audit --no-fund)

echo "==> 2/4 检查登录态"
if [ -n "${TCB_SECRET_ID:-}" ] && [ -n "${TCB_SECRET_KEY:-}" ]; then
  $CLI login --apiKeyId "$TCB_SECRET_ID" --apiKey "$TCB_SECRET_KEY"
else
  if ! $CLI env list >/dev/null 2>&1; then
    echo "还没登录。先跑：npx @cloudbase/cli@3 login"
    echo "或改用：TCB_SECRET_ID=xxx TCB_SECRET_KEY=yyy ENV_ID=xxx bash scripts/cloud-deploy.sh"
    exit 1
  fi
fi

echo "==> 3/4 部署云函数 ledger"
$CLI fn deploy ledger --dir ./cloudfunctions/ledger -e "$ENV_ID" --force

echo "==> 4/4 验证"
echo "在控制台「HTTP 访问服务 → 路由管理」里把 /ledger 指向 ledger 函数后，跑："
echo "  curl -X POST https://${ENV_ID}.app.tcloudbase.com/ledger -H 'Content-Type: application/json' -d '{\"action\":\"health\"}'"
echo
echo "如果已经配好路由，现在就能验："
curl -s -X POST "https://${ENV_ID}.app.tcloudbase.com/ledger" \
  -H 'Content-Type: application/json' \
  -d '{"action":"health"}' || echo "（路由还没配好，属正常，配完再验）"
echo
echo "环境变量别忘在控制台补：PHONE_KEY、SMS_* 等，见 docs/cloud-deploy.md"
