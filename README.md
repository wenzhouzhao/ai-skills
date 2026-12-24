# AI Skills

跨平台 AI 编程助手技能库，一套脚本 + 多工具入口。

支持 **Claude Code** · **Codex (OpenAI)** · 后续扩展更多工具。

## 目录结构

```
ai-skills/
├── README.md
├── html-format/              # HTML 单行格式化（原创）
│   ├── SKILL.md              # Claude Code 入口
│   ├── codex.md              # Codex 入口
│   └── format.py             # 核心脚本
├── web-clone/                # 网站复刻（来源见下）
│   ├── SKILL.md              # Claude Code 入口
│   ├── codex.md              # Codex 入口
│   ├── scripts/              # Node.js 辅助脚本
│   └── references/           # 参考文档
├── ishot-security-audit/     # iShot 付费水印安全审计
│   ├── SKILL.md              # Claude Code 入口
│   ├── codex.md              # Codex 入口
│   ├── ishot_security_tester.py  # 核心攻击脚本
│   └── references/           # 审计报告
├── macos-app-security-audit/ # 通用 macOS 应用安全审计方法论
│   ├── SKILL.md              # Claude Code 入口
│   ├── codex.md              # Codex 入口
│   ├── scripts/              # 辅助脚本（信息收集）
│   └── references/           # 参考文档（攻击面分类、二进制 patch 速查、报告模板）
├── claude-vision-skill/      # 多模态大模型识图（图片→文字），多 provider 智能选举 + 故障转移
│   ├── SKILL.md              # Claude Code 入口
│   ├── vision.js             # 核心脚本（OpenAI 兼容 vision API）
│   ├── providers.example.json  # 多 provider 配置范例（无密钥）
│   ├── .env.example          # 单 provider 配置范例（无密钥）
│   └── README.md             # 详细文档
├── excel-export/             # 在线表格 → Excel 导出（canvas 渲染 / 禁导出 / 只读分享都能取）
│   ├── SKILL.md              # Claude Code 入口（方法论 + 踩坑清单）
│   ├── codex.md              # Codex 入口
│   └── scripts/
│       ├── export.mjs        # 取数主脚本（官方导出优先 → 内核取值兜底）
│       └── build_xlsx.py     # 逐表 JSON → xlsx（合并/类型/列宽）
├── android-dev/              # Android 开发（skill + 配套 android-emulator MCP）
│   ├── SKILL.md              # Claude Code / ZCode 入口
│   ├── INSTALL_ENVIRONMENT.md # 环境安装指引（macOS / Windows）
│   ├── codex.md              # Codex 入口
│   ├── mcp/server.js         # 打包后的 stdio MCP server（android-emulator）
│   └── mcp.json.example      # MCP 客户端配置示例
└── (更多 skills...)
```

核心原则：**脚本即真相** — 每个 skill 的核心逻辑放在独立脚本中，AI 工具的入口文件只负责调用脚本，不重复实现逻辑。

## 已收录 Skills

### html-format

单行/压缩 HTML 格式化，自动识别 4 种格式类型并选择最优策略。附带内联 base64 图片/字体抽离（语义命名、跨文件去重）与内联 `<style>` CSS 抽离；对 `<style>`/`<script>`/`<pre>`/`<textarea>`/注释做**内容零改动**保护（这些区段先摘出、排完原样放回）。

```bash
python3 html-format/format.py .
python3 html-format/format.py --selftest    # 自检 10 条断言，改排版逻辑后先跑
```

### web-clone

网站复刻/克隆方法论。覆盖静态站、React/Vue/Next 内容站、WebGL/Canvas 重前端站三大分支。

> 📌 来源：https://github.com/Jane-xiaoer/claude-skill-web-clone （已获授权，MIT License）

### ishot-security-audit

iShot 付费水印安全审计与绕过复现。ARM64 二进制 CBZ→B patch 攻击、Plist 篡改分析、重签名与权限重置。

```bash
sudo python3 ishot-security-audit/ishot_security_tester.py auto
```

### macos-app-security-audit

通用 macOS 应用安全审计方法论（playbook 型 skill）。覆盖信息收集、攻击面映射、ARM64 二进制 patch、dylib 注入、网络重放、Keychain 操纵、时间篡改、重签名等完整攻击面，含标准化漏洞报告模板。不绑定任何具体应用。

```bash
bash macos-app-security-audit/scripts/macos_recon.sh /path/to/Target.app
```

### claude-vision-skill

让没有识图能力的模型获得识图能力——把图片发给有 vision 的模型，用文字描述回来。支持多 provider 智能选举（按历史成功率 + 平均耗时）+ 故障转移；公网图片 URL 输入时，优先选中「仅支持公开 URL」的 provider。

```bash
node claude-vision-skill/vision.js "<图片路径>" "描述这张图"
# 或公网图片：
node claude-vision-skill/vision.js --url "https://example.com/img.png" "描述这张图"
```

> 📌 基于 https://github.com/asuojun/claude-vision-skill 二次开发（已新增多模型选举、故障转移、公网 URL 优先）

### excel-export

把在线表格链接导出成本地 `.xlsx`：全部工作表、值/类型/合并/行列完整，不丢行不丢列不改数据。

两段式策略——**有导出权限且已登录 → 先走官方导出**（原件另存，带样式/公式/链接/图片）；**否则回退到读页面表格内核模型**（canvas 渲染的表读不到 DOM，也不要用 OCR）。含连续 3 次计数一致的稳定性判定、脏合并去重与 anchor 上提、真实行列范围计算、导出后三重自检。

```bash
# 全部工作表
node excel-export/scripts/export.mjs "<表格链接>" --out "<输出路径>"

# 只导部分工作表 / 要官方原件（需登录一次）
node excel-export/scripts/export.mjs "<表格链接>" --sheets "<表A>,<表B>" --out "<输出路径>"
node excel-export/scripts/export.mjs "<表格链接>" --login --official --out "<输出路径>"
```

依赖：Node ≥ 18 + `playwright-core`（或设 `PW_PLAYWRIGHT_PATH`）、本机 Chrome/Chromium（或设 `CHROME_PATH`）、生成 xlsx 需 `openpyxl`。不绑定单一平台，换平台只加一条 URL 规则 + 改内核入口名。

### android-dev

Android 开发技能，配套 `android-emulator` stdio MCP server（23 个工具）：`android_preflight` 诊断 → 发现/创建项目 → Gradle 构建并在 Android Emulator（或 USB 设备）安装启动 → 截图验证 → logcat / UI Automator 自动化。覆盖 SDK、adb、AVD、截图、日志、点击/滑动/输入等。

```bash
# 独立运行 MCP server（需 Node ≥ 24，MCP initialize 返回 android-emulator 0.1.3）
node android-dev/mcp/server.js
```

MCP 配置见 `android-dev/mcp.json.example`（把 `args[0]` 换成实际绝对路径）；环境缺失时按 `android-dev/INSTALL_ENVIRONMENT.md` 处理。ZCode 中已由官方插件 `android-emulator@zcode-plugins-official` 内置提供。

> 📌 来源：ZCode 官方插件 `android-emulator@zcode-plugins-official` v0.1.3（Z.ai，MIT License），原样收录 skill 与打包后的 MCP server。

## 安装方式

### Claude Code

```bash
# 符号链接（推荐，可同步更新）
ln -s $(pwd)/html-format ~/.claude/skills/html-format
ln -s $(pwd)/web-clone ~/.claude/skills/web-clone
ln -s $(pwd)/ishot-security-audit ~/.claude/skills/ishot-security-audit
ln -s $(pwd)/macos-app-security-audit ~/.claude/skills/macos-app-security-audit
ln -s $(pwd)/claude-vision-skill ~/.claude/skills/claude-vision-skill
ln -s $(pwd)/excel-export ~/.claude/skills/excel-export
ln -s $(pwd)/android-dev ~/.claude/skills/android-dev
```

### Codex (OpenAI)

```bash
mkdir -p <你的项目>/.codex/commands/
cp html-format/codex.md <你的项目>/.codex/commands/html-format.md
cp web-clone/codex.md <你的项目>/.codex/commands/web-clone.md
cp ishot-security-audit/codex.md <你的项目>/.codex/commands/ishot-security-audit.md
cp macos-app-security-audit/codex.md <你的项目>/.codex/commands/macos-app-security-audit.md
cp excel-export/codex.md <你的项目>/.codex/commands/excel-export.md
cp android-dev/codex.md <你的项目>/.codex/commands/android-dev.md
# android-dev 另需按 android-dev/mcp.json.example 配置 android-emulator MCP
# claude-vision-skill 暂无 Codex 入口（仅提供 SKILL.md / vision.js）
```

## 开发新 Skill

1. 在 `ai-skills/` 下创建新目录 `my-skill/`
2. 编写核心脚本 `my-skill/script.py`（或 js/mjs）
3. 创建 Claude Code 入口 `my-skill/SKILL.md`（含 YAML frontmatter）
4. 创建 Codex 入口 `my-skill/codex.md`
5. 更新本 README 的技能列表

## License

MIT
