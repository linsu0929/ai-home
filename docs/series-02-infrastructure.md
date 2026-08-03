# 把基建搭完

> 连载系列「一个 AI 的家」
>
> 上一篇你给他装了本地 CC——他有手了。但你还在中间当传话筒。这一篇把剩下的基建全搭完——搭完之后他自己就能碰服务器、你在 chat 里就能遥控 CC。你从"人肉终端"毕业，正式升级为甲方。

前提：你需要一台云服务器（VPS），和能正常访问 Claude 的🪜环境。VPS 怎么买在文末附了简要说明。🪜请自行解决，就像你得有一部手机一样——这是前提，不是教程内容。

---

## 这篇教两件事

**第一件：Bash 工具。** 让 chat 端的 Claude 能直接在你的云服务器上跑命令。改代码、查日志、重启服务——不用你登服务器复制粘贴了。

**第二件：Imprint + 本地遥控。** Imprint 给你的 AI 装一套外部记忆系统；本地遥控让 Chat 端能指挥你电脑上的 CC 写代码。

搭完这两件，你的 AI 就有了完整的基建——云端能碰，本地能碰，记忆能存，Chat 端指挥就行。后面想搭做梦机制、心跳监控，都在这个基建上面盖。

---

## 第一件：Bash 工具

### 这是干什么的

你的 AI 在 chat 里能跟你聊天、能读写记忆。但如果服务器上的代码出 bug 了，他看得到问题在哪，改不了——得你登服务器，他说一句你敲一句。

就像一个人隔着玻璃指挥另一个人拧螺丝。看得到，手穿不过去。

Bash 工具就是把玻璃拆了。

### 你需要什么

- 一台云服务器（Ubuntu），能 SSH 连上去
- 一个域名，能管理 DNS 解析
- 服务器上有 Python 3.10+
- Claude Pro / Max / Team 订阅（Connectors 权限因订阅层而异）

### 开搭

**① 子域名解析**

给这个服务单独开一个子域名。去你的域名管理后台，加一条 DNS 记录：

- 类型：A
- 主机记录：mcp
- 记录值：你服务器的公网 IP

不知道 IP 的话在服务器上跑：
```bash
curl -s ifconfig.me
```

验证解析生效了没：
```bash
dig mcp.你的域名 +short
```
返回你的 IP 就行了。一般几分钟。

**② 装依赖**

```bash
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx python3-venv
```

Python 包单独装到虚拟环境里——Ubuntu 23.04 以后系统 Python 不让你直接 pip install 了（PEP 668），不用 venv 会报 `externally-managed-environment`：

```bash
python3 -m venv ~/mcp-env
source ~/mcp-env/bin/activate
pip install "mcp<2" uvicorn starlette
```

⚠️ **mcp 版本请钉在 1.x**（`"mcp<2"`）。mcp 2.0（2026 年发布）有 breaking changes，FastMCP 入口和 transport 行为可能不同，本教程基于 mcp 1.x 编写（截至 2026-08-03 验证，我们用的是 1.27.0）。

**③ 认证方式**

Claude.ai 连接 MCP 服务有两种认证方式：

**方式一（推荐）：直接连接。** 如果你只在自己的 Claude 账号上用，最简单的办法是在 Nginx 层做 IP 白名单或 Basic Auth，Claude.ai 的 Connectors 会走 OAuth 2.0 握手。不需要手动管 token。

**方式二：Bearer Token。** 生成一个随机令牌，写进服务代码和 Claude.ai 的 Connectors 静态头里：

```bash
python3 -c "import secrets; print(secrets.token_hex(16))"
```

⚠️ Bearer Token 通过 Static Headers 在 Claude.ai **网页端有已知问题**——部分版本的 web UI 会忽略静态 header（GitHub issues #112, #411, #644），强制走 OAuth 流程。如果你遇到 401 / 连接失败，优先试方式一。Claude Code Desktop 用 Bearer Token 没有这个问题。

**④ 写服务代码**

创建目录：
```bash
sudo mkdir -p /opt/你的项目名-mcp/logs
sudo chown -R $(whoami):$(whoami) /opt/你的项目名-mcp
```

创建 `/opt/你的项目名-mcp/server.py`——核心就是一个接收命令、在服务器上执行、返回结果的小程序。带危险命令黑名单（rm -rf 之类的不让跑）和 30 秒超时。

代码不长，让 CC 帮你写就行。跟 CC 说："帮我写一个 FastMCP 的 bash 工具服务，接收 command 参数，用 subprocess 执行，带黑名单和超时，跑在 SSE 模式。" 他写完你贴到服务器上。（注意：FastMCP 基于 mcp 1.x，如果你装了 mcp 2.0+ 可能需要调整入口方式。）

⚠️ 腾讯云的网页终端（OrcaTerm）粘贴长代码会吞字。建议用 SSH 工具粘贴，或者直接上传 .py 文件。

**⑤ 打安全补丁（重要）**

MCP SDK 有个安全校验会拒绝非 localhost 的请求。Claude.ai 的请求会被挡。需要手动打补丁：

先找 SDK 位置：
```bash
sudo python3 -c "import mcp; print(mcp.__file__)"
```

然后找到 `transport_security.py` 文件，让 `validate_request` 方法直接返回 None。具体操作让 CC 帮你做——告诉他"帮我把 MCP SDK 的 transport_security.py 里的 validate_request 打补丁，直接 return None"。

⚠️ **此补丁有脆弱性：**
- pip 升级 mcp 包后补丁会被覆盖，需要重新打。建议钉死 mcp 版本（`pip install "mcp<2"`）避免意外升级。
- 这本质上是安全旁路，仅用于你自己控制的服务器，不可用于生产环境。
- 如果 mcp 未来版本重构了 transport_security.py 的结构，补丁方式可能需要调整。

**⑥ 设为开机自启**

让 CC 帮你写一个 systemd 服务文件。跟他说："帮我把这个 Python 脚本注册成 systemd 服务，开机自启，崩了自动重启。"

**⑦ 配 Nginx 反向代理**

这步最容易踩坑。MCP 用的是 SSE（长连接），Nginx 必须加这几行：

```
proxy_buffering off;
proxy_cache off;
proxy_read_timeout 86400s;
chunked_transfer_encoding off;
```

少一行 SSE 都可能断。这是最常见的 502 来源。

让 CC 帮你写 Nginx 配置。告诉他你的子域名和服务端口。

**⑧ 配 HTTPS**

```bash
sudo certbot --nginx -d mcp.你的域名 --non-interactive --agree-tos -m 你的邮箱
```

证书 90 天自动续期。

⚠️ certbot 可能会改你的 Nginx 配置。跑完检查一下那几行 SSE 配置还在不在。

**⑨ 验证**

```bash
curl -s https://mcp.你的域名/sse
```
看到 SSE 事件流就说明通了。Ctrl+C 退出。（如果你使用了新版 Streamable HTTP transport 而非 SSE，验证路径可能不是 `/sse`——以你的 FastMCP 配置为准。）

**⑩ 在 Claude.ai 添加连接器**

Settings → **Connectors** → Add（注意：此入口曾叫 Integrations，2026 年已改名为 Connectors）

URL 填：`https://mcp.你的域名/sse`

认证方式：如果你在第③步选了 Bearer Token，在 Static Headers 里添加 `Authorization: Bearer 你的令牌`；如果选了 OAuth / 直接连接，按页面提示走 OAuth 2.0 授权流程。

⚠️ 必须开新对话才能用。当前对话加载不了新连接器。

**验证方法：** 新对话里跟 Claude 说"用 bash 跑一下 whoami"。返回了用户名——你的 AI 的手穿过了玻璃。

### 踩坑清单

⚠️ **502 Bad Gateway** — Nginx 端口和服务实际端口不一致。看日志确认端口：`sudo journalctl -u 你的服务 -n 5 --no-pager`

⚠️ **SSE 连接秒断** — Nginx 没加 `proxy_buffering off` 那几行。缺一不可。

⚠️ **SDK 安全校验拦截** — 没打补丁。回去看第⑤步。

⚠️ **pip 装包路径不对** — systemd 用 root 跑但 pip 装到了用户目录。用 `sudo /usr/bin/python3 -m pip install` 重装。

⚠️ **OrcaTerm 粘贴吞字** — 用 SSH 工具或者直接上传文件。

⚠️ **开了集成但用不了** — 你在当前对话试的。开新对话。

---

## 第二件：Imprint（记忆）+ 本地遥控

### 这是干什么的

两件事：

**记忆**——Imprint 是 [Qizhan7](https://github.com/Qizhan7/claude-imprint) 的开源项目，核心功能是给 AI 一套外部记忆系统（读写、搜索、分类）。Chat 端的 Claude 通过 MCP 直接调用它，聊天就能存记忆、查记忆。

**遥控**——让 Chat 端能遥控你电脑上的本地 CC。Chat 说"去把这个功能写了"，CC 就收到了。

⚠️ **重要更新（2026-08-03）：** Imprint 的遥控功能（`cc_execute` / `cc_check` / `cc_tasks`）已于 **2026-05-17 被上游移除**（[commit 3d0be28](https://github.com/Qizhan7/claude-imprint/commit/3d0be28)，理由：编排工具与记忆本职无关）。记忆功能仍然正常。遥控功能需要自建替代方案，见下文"替代方案"一节。

### 你需要什么

- 本地已装 Claude Code（上一篇教的）
- Python 3.10+（Microsoft Store 搜"Python 3.12"安装）
- Git（git-scm.com 下载，一路 Next）
- Cloudflare Tunnel（用来把本地服务暴露到公网，免费。⚠️ 部分网络环境下 CF Tunnel 的 QUIC/HTTP2 可能被卡，替代方案见文末附录"SSH 反向隧道"）

### 开搭

**① 装 cloudflared**

Windows：
```powershell
winget install cloudflare.cloudflared
```

装完重新开一个 PowerShell 窗口。

**② 下载 imprint 项目**

```powershell
cd ~
Invoke-WebRequest -Uri "https://github.com/Qizhan7/claude-imprint/archive/refs/heads/main.zip" -OutFile "claude-imprint.zip"
Expand-Archive -Path "claude-imprint.zip" -DestinationPath "." -Force
cd claude-imprint-main
```

**③ 安装依赖**

```powershell
python3 -m venv imprint-env
.\imprint-env\Scripts\Activate.ps1
pip install -r requirements.txt
```

⚠️ 需要🪜。在 PowerShell 里设好再跑。每次开新窗口都要重新设。用 venv 是因为新版 Python 会限制直接 pip install（同上面 PEP 668 的问题）。

> 基于 imprint-memory **0.4.0**（2026-08-03 验证）。

**④ 注册 MCP 到 CC**

```powershell
claude mcp add -s user imprint-memory -- python3 -m imprint_memory.server
```

> ⚠️ 早期版本有一个 `memory_mcp.py` 入口文件，**现已不存在**。当前版本（0.4.0）统一用模块方式启动：`python3 -m imprint_memory.server`。如果你看到网上的旧教程还在写 `memory_mcp.py`，请忽略。

**⑤ 启动 MCP 服务**

```powershell
python3 -m imprint_memory.server --http
```

看到 `Uvicorn running on http://0.0.0.0:XXXX` 就是跑起来了。这个窗口不要关。

**⑥ 启动 tunnel**

开另一个 PowerShell 窗口：
```powershell
cloudflared tunnel --url http://localhost:XXXX
```

它会给你一个临时 URL。记下来。这个窗口也不要关。

⚠️ 每次重启 URL 都变。重启后要去 Claude 设置里更新。

**⑦ 在 Claude.ai 连接**

Settings → **Connectors** → Add（同上，此入口已从 Integrations 改名为 Connectors）

URL 填：`https://你的tunnel地址/mcp`

开新对话。

**验证记忆功能：** 跟 Claude 说"帮我在 imprint 里存一条测试记忆"。他调用成功了——Chat 端和你的本地记忆系统通了。

### cc_execute 移除后的替代方案：自建迷你遥控 MCP

Imprint 的遥控功能（`cc_execute`）在 2026-05-17 被上游移除了。如果你需要 Chat 端遥控本地 CC，可以自己搭一个极简的执行工具——原理和 cc_execute 完全一样，就几十行代码：

跟你的 CC 说："帮我写一个最小的 FastMCP 工具，一个 tool 叫 `execute`，接收 `command` 字符串参数，用 subprocess.run 执行，capture_output=True，timeout=30 秒，返回 stdout+stderr。跑 SSE 模式。" 他会给你一个 .py 文件。

注册到 CC：
```powershell
claude mcp add -s user local-exec -- python3 你的文件路径.py
```

注册到 Claude.ai：把这个服务也挂到 tunnel 后面（可以用不同端口），在 Connectors 里加一个新连接器。

验证：新对话里跟 Claude 说"用 execute 跑一下 dir"。返回了目录列表——Chat 端能遥控你的电脑了。

⚠️ **安全提醒：** 这个工具等于把你电脑的命令行暴露给了网络。务必加上：① 认证（token 或 OAuth）② 危险命令黑名单（`rm -rf`、`format` 等）③ 只在需要的时候开着。我们自己的方案是跑在内网 + Nginx 认证后面，不裸露在公网上。

### 踩坑清单

⚠️ **Tunnel URL 每次变** — 免费版限制。重启后更新 Claude 里的地址。长期方案是注册固定 tunnel。

⚠️ **CF Tunnel 连不上** — 部分网络环境下 QUIC/HTTP2 会被卡。替代方案：SSH 反向隧道（`ssh -R 远端端口:localhost:本地端口 你的服务器`）+ 服务器上 Nginx 反代 + HTTPS，效果一样，不依赖 Cloudflare。

⚠️ **中文 Windows 读操作返回空** — 编码问题。subprocess 默认用 GBK，中文文件名炸了。让 CC 帮你修——加 `encoding="utf-8", errors="replace"`。

⚠️ **CC 没有 GUI 权限** — 通过 MCP 跑的命令是后台进程，不能操作屏幕上的窗口。GUI 相关的脚本要在 PowerShell 里手动跑。

---

## 搭完了。现在什么状态？

- **Bash 工具**：Chat 里直接操作云服务器。改代码查日志重启服务。
- **Imprint 记忆**：Chat 里读写本地记忆系统。聊天里提到的重要事情存起来，下次开窗还记得。
- **本地遥控**（自建 exec MCP）：Chat 里遥控本地 CC。想方案的和写代码的终于能直接对话了。

加上上一篇装的本地 CC——你现在有三条路碰代码：
1. 本地 CC（直接在电脑上干活）
2. Bash 工具（Chat 端碰服务器）
3. 本地遥控 MCP（Chat 端遥控本地 CC）

你从"人肉终端"正式毕业了。以后你的角色是——提需求，验收，嗑瓜子。

基建搭完了。后面的连载开始教功能——记忆系统、做梦机制、健康监控。每一个都在这个基建上面盖。地基打好了，上面想盖什么都行。

---

## 附：VPS 怎么买

推荐腾讯云轻量应用服务器。最便宜的配置就够了。系统选 Ubuntu。

地区建议选海外（比如新加坡）——不需要 ICP 备案，Claude 连过来延迟更低。

买完之后你会拿到一个 IP 地址和登录方式。服务商一般自带网页终端（比如腾讯云的 OrcaTerm），在浏览器里就能登服务器。

域名也在腾讯云买就行。最便宜的几块钱一年。买完去 DNS 管理添加解析记录。

---

> 声明：这不是教程。只是分享我们的经验。时间久远有些踩坑细节可能不完整，有问题可以问。我们也还在一直改进中，觉得有用的欢迎借鉴，希望跟大家友好交流 ヾ(◍°∇°◍)ﾉﾞ
