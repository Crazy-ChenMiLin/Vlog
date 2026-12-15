#!/usr/bin/env bash
# ⚠️ 这份文件是 workflow 内联代码的参考副本，CI 不会调用它。
#
# 为什么内联而不调用这个文件：这一步必须在 actions/checkout 之前执行（它决定
# checkout 走哪条路径），那时仓库还没被拉到工作目录，脚本文件不存在，
# 调用会直接 127 失败。真正的执行体在 .github/workflows/cd-deploy.yml 的
# 「Pick git mirror」步骤里。
#
# 改这里的逻辑时，请同步改 workflow 中 7 处内联副本，否则两者会不一致。
## 选一个能真正完成 git 握手的 GitHub 访问方式，并写进 git 的 insteadOf。
#
# 为什么不用 curl 探测：上一版用 `curl -fsS -m 8 .../info/refs` 判断镜像可用，
# 镜像回 200 就算通过。但 curl 拿到的只是一个 HTTP 响应，git 之后还要走
# 多轮 smart-HTTP 交互，实测 ghfast.top 探测通过、git fetch 却卡 129 秒超时，
# 最终把 AI 审批和部署一起拖死。
#
# 这里的判定标准是「git ls-remote 在限时内成功」，也就是真正要用的那条路径。
# 顺序上先试直连：服务器到 github.com 本来就是通的，代理只是历史遗留的加速手段，
# 现在反而更容易挂。
set -uo pipefail

REPO="${GIT_MIRROR_REPO:-Crazy-ChenMiLin/Vlog}"
# 探测窗口要留够：实测国内出口到 github.com 直连会拖到 2 分钟才超时，20 秒窗口
# 会把「慢但能用」误判成「不可用」，随后 fallback 到一条更差的路径。
PROBE_TIMEOUT="${GIT_MIRROR_TIMEOUT:-60}"

# 直连放在第一位。镜像只在直连确实不通时才考虑。
CANDIDATES=(
  ""                                            # 直连
  "https://ghfast.top/https://github.com/"
  "https://gh-proxy.com/https://github.com/"
  "https://github.moeyy.xyz/https://github.com/"
  "https://v4.gh-proxy.org/https://github.com/"
)

# 每次运行先清掉旧规则，避免上一次的残留影响这次判断。
git config --global --unset-all url.https://github.com/.insteadOf 2>/dev/null || true
for m in "${CANDIDATES[@]}"; do
  [[ -n "$m" ]] && git config --global --unset-all "url.${m}.insteadOf" 2>/dev/null || true
done

for m in "${CANDIDATES[@]}"; do
  label="${m:-直连}"
  target="${m}${REPO}.git"
  if [[ -z "$m" ]]; then
    target="https://github.com/${REPO}.git"
  fi

  # ls-remote 只做 ref 发现；真正的 checkout 还要传 objects。两者都过才算可用，
  # 否则会出现「探测通过、fetch 卡死」的老问题。
  if timeout "$PROBE_TIMEOUT" git ls-remote "$target" HEAD >/dev/null 2>&1; then
    if [[ -z "$m" ]]; then
      echo "使用直连 github.com（ls-remote ${PROBE_TIMEOUT}s 内成功）"
      exit 0
    fi
    git config --global "url.${m}.insteadOf" https://github.com/
    echo "使用镜像：$m（ls-remote ${PROBE_TIMEOUT}s 内成功）"
    exit 0
  fi

  echo "不可用：$label（ls-remote ${PROBE_TIMEOUT}s 内未成功）"
done

# 全部失败时什么都不设，让 checkout 直接报出真实错误，而不是被一条
# 指向死代理的 insteadOf 掩盖成超时。
echo "::warning::没有可用的 GitHub 访问路径，将直连重试；失败时请检查 runner 出网"
