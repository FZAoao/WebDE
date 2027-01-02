#!/usr/bin/env bash
set -euo pipefail

# =========================================
# 配置区
# =========================================

# 这里填写你的密码(默认为admin)。
# 为了安全起见，请不要使用容易被破解的弱密码。
export WEBDE_PASSWORD="${WEBDE_PASSWORD:-admin}"

# 这里填写WebDE的根目录。
export WEBDE_ROOT="${WEBDE_ROOT:-/}"

# 这里填写WebDE的WebUI端口号。
export WEBDE_PORT="${WEBDE_PORT:-8080}"

# =========================================
# 配置区结束
# =========================================

exec npm start

