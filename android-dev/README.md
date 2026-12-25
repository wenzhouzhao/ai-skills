# android-dev

Android 开发技能（skill）+ 配套 MCP server（`android-emulator`），用于在桌面 Android Emulator 或 USB 设备上创建、构建、运行、调试、截图、轻量 UI 自动化 Android 应用。

> 来源：ZCode 官方插件 `android-emulator@zcode-plugins-official` v0.1.3（作者 Z.ai，MIT License）。本目录原样收录插件内的 `android-dev` skill 与打包后的 stdio MCP server；仅路径引用与说明文档做了仓库化适配。

## 目录内容

```
android-dev/
├── SKILL.md                       # skill 入口（工作流、工具约定、排错）
├── INSTALL_ENVIRONMENT.md         # 环境缺失时的 macOS / Windows 安装指引
├── codex.md                       # Codex 入口
├── mcp/server.js                  # 打包后的 stdio MCP server（自包含 bundle，Node ≥ 24）
├── mcp.json.example               # MCP 客户端配置示例（Claude Code / Codex 等）
├── commands/android-dev.md        # /android-dev 斜杠命令定义
└── templates/compose-app/README.md # 模板占位说明（项目模板实际内联在 server.js 中）
```

## 使用方式

### ZCode

插件已内置（`android-emulator@zcode-plugins-official`），启用后即可使用 `/android-dev` 和 `mcp__android_emulator__*` 工具，无需额外配置。也可把 `mcp.json.example` 中的配置粘贴到 `~/.zcode/cli/config.json` 的 `mcp.servers` 下并替换为绝对路径后独立使用。

### Claude Code / Codex

1. 配置 MCP server：复制 `mcp.json.example` 到项目的 `.mcp.json`（或对应工具的 MCP 配置），把 `args[0]` 替换为本目录 `mcp/server.js` 的绝对路径。
2. 把本目录作为 skill 安装（例如 `ln -s $(pwd)/android-dev ~/.claude/skills/android-dev`）。

MCP 工具在 ZCode 中暴露为 `mcp__android_emulator__<tool>`（server 名 `android-emulator` 归一化后的结果）；其他客户端按各自命名规则显示。

### 环境变量

由 `mcp.json.example` 的 `env` 传入，全部可省略：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ANDROID_PLUGIN_DATA` | `<tmp>/android-emulator-plugin` | 插件数据目录 |
| `ANDROID_PLUGIN_SDK_PATH` | 空（回退 `ANDROID_HOME` / `ANDROID_SDK_ROOT` / 常见路径） | Android SDK 根目录 |
| `ANDROID_PLUGIN_DEFAULT_AVD` | `medium_phone` | 默认 AVD / 设备名 |
| `ANDROID_PLUGIN_API_LEVEL` | `35` | Android API level |
| `ANDROID_PLUGIN_BUILD_TOOLS_VERSION` | `35.0.0` | build-tools 版本 |
| `ANDROID_PLUGIN_SYSTEM_IMAGE_VARIANT` | `default` | 系统镜像变体（`default` / `google_apis` / `google_apis_playstore`） |
| `ANDROID_PLUGIN_SYSTEM_IMAGE_ABI` | 空（arm64 主机 `arm64-v8a`，其余 `x86_64`） | 系统镜像 ABI |
| `ANDROID_PLUGIN_JDK_MAJOR` | `17` | JDK 主版本 |

## MCP 工具（23 个）

- 诊断：`android_preflight`
- 项目：`android_discover_project`、`android_create_app`
- 构建运行：`android_build_app`、`android_build_and_run`
- 设备/模拟器：`android_list_devices`、`android_list_avds`、`android_create_avd`、`android_start_emulator`、`android_stop_emulator`
- 应用控制：`android_install_app`、`android_launch_app`、`android_terminate_app`、`android_open_url`
- 观测：`android_screenshot`、`android_logs`
- UI 自动化：`android_ui_status`、`android_ui_describe`、`android_ui_resolve`、`android_ui_tap`、`android_ui_swipe`、`android_ui_type_text`、`android_ui_keyevent`

## 环境要求

- macOS 或 Windows（Linux 在 P0 明确不支持，`android_preflight` 会报 unsupported host）
- Node.js ≥ 24
- Android SDK command-line tools、platform-tools（`adb`）
- 模拟器工作流：emulator 工具 + 至少一个 AVD
- USB 设备工作流：已开启 USB 调试的 ready 设备（可无 AVD，直接传 `serial`）
- 可选：`PATH` 中有 `gradle`（生成项目缺少 wrapper 时用）

自检：

```bash
# MCP initialize 应返回 serverInfo: {"name":"android-emulator","version":"0.1.3"}，tools/list 共 23 个工具
node android-dev/mcp/server.js
```

## 常见启动问题排查（macOS 实测）

### 启动即卡死：`QEMU2 CPU0 thread no response` / exit 139

- 现象：日志出现 `detected a hanging thread 'QEMU2 CPU0 thread'`，随后进程 SIGSEGV（exit 139），macOS 弹出 `qemu-system-aarch64` 崩溃报告。
- 原因：emulator 的 virtio-wifi 通过 gRPC 连接本机 netsimd。若 shell 设置了 `http_proxy` / `https_proxy` / `ALL_PROXY` 且没有 `no_proxy`，gRPC 会把发往 `localhost` 的连接也送进代理；代理不转发 localhost 时，`NetsimWifiForwarder::init → GetChannel` 永远等不到 netsimd，约 15 秒后 hang detector 主动 SIGSEGV 生成 dump。
- 解决：启动 emulator 时清掉代理变量，或至少给 localhost 加 `no_proxy`：

```bash
# 方式一（已验证，最稳）
env -u http_proxy -u https_proxy -u all_proxy \
    -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY \
  "$ANDROID_HOME/emulator/emulator" -avd <name> ...

# 方式二：保留外网代理，只绕过 localhost
export no_proxy="localhost,127.0.0.1,::1"
export NO_PROXY="localhost,127.0.0.1,::1"
```

- 验证：`lsof -nP -p <qemu-pid> | grep 7897`（代理端口）不应出现连接；netsimd 日志不应在 15 秒后出现 `Startup timeout reached (no devices connected)`。

### Boot 完成后 emulator 立刻退出（exit 0），`adb devices` 一直为空

- 检查 `~/.android/avd/<name>.avd/config.ini` 及生成的 `hardware-qemu.ini`：`test.quitAfterBootTimeOut` 必须为 `-1`。正数等价于 `-quit-after-boot <timeout>`：guest 一启动完成就自动退出，所以 `Boot completed in ... ms` 后紧接着打印 `Failed to restore previous context: 12297`（gfxstream 关闭 GL 上下文时的 EGL 报错）、netsim `GOAWAY/CANCELLED`、`Saving snapshot` 等退出清理日志——这些是**退出结果**，不是退出原因。
- 不要为了“防挂起”把它改成正数，也不要额外传 `-quit-after-boot`（除非确实需要 boot 完自动退出）。
- `adb devices` 为空时，先确认 qemu 进程仍存活、`sys.boot_completed=1`，再检查以上两项。

### 启动时弹出 `Android Emulator closed unexpectedly`

- 之前崩溃留下的 dump 在 `/tmp/android-$USER/emu-crash-*/completed/`；下一次启动会弹模态征询框，无人点击会阻塞 UI。
- 处理：点 `Don't send`（不想上报可取消勾选自动发送），或清理临时目录里的 `.dmp`。

## 维护

上游插件更新后从缓存同步（当前版本 0.1.3）：

```bash
SRC=~/.zcode/cli/plugins/cache/zcode-plugins-official/android-emulator/0.1.3
cp "$SRC/skills/android-dev/SKILL.md" android-dev/SKILL.md
cp "$SRC/skills/android-dev/INSTALL_ENVIRONMENT.md" android-dev/INSTALL_ENVIRONMENT.md
cp "$SRC/dist/mcp/server.js" android-dev/mcp/server.js
```
