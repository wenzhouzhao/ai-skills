---
name: excel-export
description: 把在线表格链接导出成本地 .xlsx（全部工作表、值/类型/合并/行列完整）。适用于 canvas 渲染、DOM 里读不到单元格、页面禁用「导出/复制」或只读分享的在线表格。策略是两段式：文档有导出权限且当前已登录就先走官方导出拿「原件另存」级文件，否则回退到读页面表格内核模型；含稳定性判定、脏合并处理、逐格校验与踩坑清单。当用户给出在线表格链接要求导出/下载/转 Excel/离线保存，或抱怨导出的表缺行缺列缺合并、数据对不上时使用。不绑定单一平台，换平台只需加一条 URL 规则。
---

# 在线表格 → Excel 导出

把「一个在线表格链接」变成「本地一个能直接用 Excel 打开、不丢行不丢列不改数据」的 `.xlsx`。

## 0. 先判断走哪条路（这是全篇最重要的一步）

```
拿到链接
├─ 能否不做任何事就拿到官方导出文件？   → 走官方导出（§3），首选，样式/公式/链接/图片全保真
│    条件：文档 can_export=1 且 当前已有登录态
└─ 否则                              → 走内核取值（§4），本技能主体
     条件：能匿名打开、能在浏览器里看到内容
     拿不到：文档需要登录/密码/申请权限 → 停下来要登录态或授权，不要猜内容、不要编数据
```

**实测事实（容易踩的坑）**：「文档有导出权限」≠「匿名能导出」。权限位是文档属性，导出接口另要**登录身份**；匿名调导出接口通常直接返回 `403 用户身份认证失败`。所以看到 `can_export=1` 不要宣布成功，先确认登录态。

两类产物的差别要提前跟使用者讲清楚：

| | 官方导出 | 内核取值 |
|---|---|---|
| 值 / 行列 / 合并 | ✅ | ✅ |
| 字体颜色、边框、条件格式 | ✅ | ❌ |
| 公式（保留为公式） | ✅ | ❌ 落成结果值 |
| 超链接、图片、批注、数据验证 | ✅ | ❌（链接文字仍在） |
| 行高列宽、冻结、打印设置 | ✅ | 近似 |

## 1. 快速用法

```bash
# 默认：全部工作表，自动决定官方 or 内核
node scripts/export.mjs "<表格链接>" --out "<输出路径>"

# 只导指定工作表（名称或工作表 ID，逗号分隔）
node scripts/export.mjs "<表格链接>" --sheets "<工作表A>,<工作表B>" --out "<输出路径>"

# 需要登录态：弹窗人工登录一次，登录态落 ~/.cache/sheet-export-profile 复用
node scripts/export.mjs "<表格链接>" --login --official --out "<输出路径>"

# 只想要官方那一版，官方拿不到就失败（不偷偷用内核版顶替）
node scripts/export.mjs "<表格链接>" --official --out "<输出路径>"

# 留原始 JSON 便于逐格复核
node scripts/export.mjs "<表格链接>" --json "<JSON目录>" --out "<输出路径>"
```

全部参数：

| 参数 | 说明 |
|---|---|
| `--out <路径>` | 输出 .xlsx（默认 `<文档标题>.xlsx`） |
| `--sheets <A,B>` | 只导这些工作表（名称或 ID，逗号分隔） |
| `--official` | 只要官方导出产物，拿不到就失败，不偷偷用内核版顶替 |
| `--force-internal` | 强制跳官方导出，直接走内核取值 |
| `--login` | 开一个可见窗口人工登录/扫码，登录态落 profile 复用 |
| `--login-wait <ms>` | 等登录的时长，默认 180000（配合 `--login`） |
| `--json <目录>` | 额外留每表原始 JSON，便于逐格复核 |
| `--width <数字>` | 生成 xlsx 时的默认列宽 |

依赖：Node ≥ 18、`playwright-core`（`npm i -g playwright-core`，或设 `PW_PLAYWRIGHT_PATH`）、本机 Chrome/Chromium（自动探测，或设 `CHROME_PATH`）；生成 xlsx 需要 `openpyxl`（`python3 -m pip install --user openpyxl`）。

退出码：`0` 成功；`2` 需要登录/无权限；`3` 页面结构不认识（多半是前端改版）；`4` 运行环境问题。

## 2. 核心认知：为什么不能靠 DOM 抓或 OCR

这类表格是 **canvas 渲染**：DOM 里只有一层 `canvas` 和工具栏，单元格文本不在无障碍树里，`innerText` 拿不到内容，浏览器自动化工具的元素查找完全失效。

但页面运行时一定加载了**表格内核**，模型在内存里：

```js
// 典型入口（不同产品命名不同，但结构类似）
window.<App>.workbook.worksheetManager         // 工作表管理器
  .getSheetBySheetIndex(i) / .getSheetList()   // 列工作表
  .getSheetBySheetId(id)                       // 按 ID 取
sheet.getSheetName() / .getSheetId()
sheet.getRowCount() / .getColCount()           // ⚠ 表格设定范围，不是内容范围
sheet.getCellDataAtPosition(r, c)              // 0-based，返回单元格对象
sheet.getMergeReference(row, col)              // 合并区域引用
```

不要 OCR：错位、串列、数字认错、空列丢失，且无法还原合并。

`export.mjs` 里 `IN_PAGE.*` 就是这层的平台适配点；换平台只改这里 + `URL_PATTERNS`。

## 3. 官方导出（有权限 + 已登录时首选）

接口族（异步任务三步，实测可用）：

```
① POST /v1/export/export_office?u=<身份标识>
     body: docId=<文档ID>&version=2&exportSource=client   → { operationId }
② GET  /v1/export/query_progress?u=<身份标识>&operationId=<id>
     → { progress: 0..100, file_url }
③ GET  <file_url>                                        → 二进制 xlsx
```

要点：

- **身份标识**从页面全局取（如 `window.nowUserIndex` / cookie 里的 uid）。取不到就是未登录，直接放弃官方分支，别硬试。
- 轮询到 `progress === 100` 且有 `file_url` 才算成功；每次间隔 1.5s、上限约 60s。
- 下载后用魔数校验：`PK\x03\x04`，且 zip 内有 `xl/workbook.xml` 或 `xl/worksheets`。没通过就当失败。
- 失败要能分辨「没登录」和「接口变了」：前者提示用户登录，后者才回退内核取值。
- 界面上的「导出 / 更多 → 导出为」是兜底：只读匿名视图通常根本不渲染导出入口，所以不要指望它；有登录态时可以按文字点一次作为第二兜底。

## 4. 内核取值配方（无权限/匿名/只读时）

**逐工作表，不要一次抓全表。** 表格内核是懒加载的：切到某张表，它才构建这张表的数据。所以流程是「列出工作表 → 逐个切 tab → 抽一张 → 下一张」。

```js
// 1) 列表（名称 + ID；顺序即 tab 顺序）
const mgr = window.<App>.workbook.worksheetManager;
// 2) 切表：优先用产品自身的激活接口（selectSheet / activate / click tab 元素）
//    返回的 activeSheetId 必须等于目标，否则说明没切过去，继续等
// 3) 抽一张：核心循环（0-based）
for (let r = 0; r < rowsLimit && !stable; r++) ...
```

三个必做判定：

1. **稳定性**：连续 3 次采样「有值单元格数量」完全一致才收数，否则继续等。首屏渲染未完成时先抽会稳定地少一大片（这个坑会伪装成「原表就这么多」）。
2. **真实行列范围**：`getRowCount()/getColCount()` 返回的是表格设定范围（常见 200×26 这种整数），不是内容范围。真实范围按「有值单元格的最大 row/col」∪「合并区域的最大 row/col」算，两者都要算，否则合并到底部/右侧的空格会丢。原值另存一份（如 `sheetRows/sheetCols`）便于排错。
3. **合并区域完整收集**：`getMergeReference()` **对空单元格也必须调**——合并区里除左上角外全是「空但有合并」的格子。只对有值格调，会漏掉一大半合并，导出的表看着有内容但版式全散。

单元格取值按类型分派（类型码各产品不同，但语义就这几类）：

| 语义 | 取什么 | 落盘 |
|---|---|---|
| 数字 | 数值本身 | 写成数字（别转字符串，否则 Excel 里不能求和/排序） |
| 文本 | 值 | 原样字符串 |
| 公式 | **结果值**（不是公式串） | 写成值；`=` 开头的文本强制按文本写，避免被 Excel 当公式 |
| 富文本 | 拼所有 run 的文本，**不拼样式串** | 纯文本（拼样式会残留字体名/颜色码） |
| 日期 | 显示值或规范化后的日期 | 按文本或日期，别落成序列号 |

## 5. 脏数据与自检

**脏合并**：同一合并区域会被区间内多个单元格重复上报（一个 `A1:C1` 可能被报 3 次）。处理规则：

1. 按 `(startRow, startCol, endRow, endCol)` 去重；
2. anchor 固定取区间左上角；
3. 若 anchor 为空但区间内有值 → 把该值上提到 anchor（否则整块丢字）；
4. 其余被覆盖格丢弃，并**计数打印**（丢弃数应远小于写入数，突然变大说明去重规则错了）。

**导出后必查（按顺序）**：

```bash
# a) 结构与格数
python3 - <<'EOF'
from openpyxl import load_workbook
wb = load_workbook("<输出路径>")
for ws in wb.worksheets:
    n = sum(1 for row in ws.iter_rows() for c in row if c.value not in (None, ''))
    print(ws.title, f"{ws.max_row}x{ws.max_column}", n, "格", len(ws.merged_cells.ranges), "合并")
EOF

# b) 能否被真正的办公软件打开（最快发现非法 XML / 重叠合并）
soffice --headless --convert-to pdf --outdir <临时目录> "<输出路径>"

# c) 合并区域不得重叠（重叠 = Excel 打开即报「需要修复」）
```

再抽 1 张表渲染成图，和页面肉眼比对一次表头、首行、合并块；有原始 JSON 时逐格比对值，报「比对 N 格 / 不一致 0」。

## 6. 踩坑清单

- **切 tab 没成功就当抽到了**：`activeSheetId !== 目标` 时抽到的是上一张表，会静默把同一张表写两次。
- **等待过早**：拿首屏快照当全量，少行少列且看起来「很合理」。用连续 3 次计数一致判定。
- **只对非空格取合并**：合并丢一半。
- **行列数用设定范围**：表面 200×26，实际 20×10，下游按行列遍历会拿到一堆空行。
- **数字写成字符串**：Excel 里左侧有小绿三角，不能求和。
- **`=` 开头的文本**：不强制文本就变成公式，打开报错。
- **富文本拼样式串**：表头出现 `SimHei` / `FFFFFFFF` 之类残留，或首字符被吃掉。
- **一次抓全表**：内核懒加载，没切过的表拿不到数据。
- **官方导出失败就宣布失败**：先分清是「没登录」还是「接口没了」，前者要提示登录，后者才回退。

## 7. 扩展（本次未实现）

- **换平台**：在 `URL_PATTERNS` 加一条正则（域名 + 文档 ID 位置），再改 `IN_PAGE.*` 里的内核入口名；其它逻辑（稳定性判定、合并收集、类型分派、build_xlsx）都不用动。
- **换文档类型**：Word/PPT/PDF 等是另一条取数路径（页面里没有「表格内核」这种结构化模型，得走各自的导出接口或文档树），本技能不覆盖；`build_xlsx.py` 只负责「逐表 JSON → xlsx」这一段，与取数层解耦，可复用。
- **样式还原**：内核只给值，想要样式得走官方导出。别试图从 canvas 像素反推样式。
