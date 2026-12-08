#!/usr/bin/env python3
"""build_xlsx.py — 把 export.mjs 抽出的逐表 JSON 拼成 .xlsx

用法：python3 build_xlsx.py <json目录> <输出.xlsx> [--width 10.7]
输入：目录内 sheet_*.json，结构
      {index, id, name, rows, cols,
       cells:[{r,c,v}],                       # 0-based
       merges:[[r,c,{startRowIndex,startColIndex,endRowIndex,endColIndex}], ...]}
输出：xlsx（一个工作表一个 sheet，保持 tab 顺序，保留合并单元格与网格宽度）
"""
import sys, os, json, glob

def main():
    if len(sys.argv) < 3:
        print(__doc__); sys.exit(2)
    src, out = sys.argv[1], sys.argv[2]
    width = 10.7
    if '--width' in sys.argv:
        width = float(sys.argv[sys.argv.index('--width') + 1])
        if width <= 0: width = None

    try:
        from openpyxl import Workbook
        from openpyxl.utils import get_column_letter
    except ImportError:
        print('缺少 openpyxl：python3 -m pip install --user openpyxl'); sys.exit(4)

    wb = Workbook(); wb.remove(wb.active)
    total_w = total_m = total_drop = 0
    for fp in sorted(glob.glob(os.path.join(src, 'sheet_*.json'))):
        d = json.load(open(fp, encoding='utf-8'))
        name = (d.get('name') or d.get('id') or 'sheet')[:31]
        ws = wb.create_sheet(title=name)

        # 合并区间按 range 去重；anchor 固定取区间左上角
        ranges = sorted({(m[2]['startRowIndex'], m[2]['startColIndex'],
                          m[2]['endRowIndex'], m[2]['endColIndex'])
                         for m in d.get('merges', [])})

        cellmap = {(c['r'], c['c']): c['v'] for c in d.get('cells', [])}

        covered = set()
        for (sr, sc, er, ec) in ranges:
            for rr in range(sr, er + 1):
                for cc in range(sc, ec + 1):
                    if (rr, cc) != (sr, sc):
                        covered.add((rr, cc))

        # 脏合并兜底：anchor 没值但区间内有值 → 上提到 anchor，避免整块丢字
        for (sr, sc, er, ec) in ranges:
            if (sr, sc) not in cellmap:
                for rr in range(sr, er + 1):
                    for cc in range(sc, ec + 1):
                        if (rr, cc) in cellmap:
                            cellmap[(sr, sc)] = cellmap[(rr, cc)]
                            break
                    if (sr, sc) in cellmap:
                        break

        written = dropped = 0
        for (r, c), v in cellmap.items():
            if (r, c) in covered:
                dropped += 1
                continue
            cell = ws.cell(row=r + 1, column=c + 1)
            if isinstance(v, bool):
                cell.value = v
            elif isinstance(v, (int, float)):
                cell.value = v
            else:
                s = str(v)
                cell.value = s
                if s.startswith('='):
                    cell.data_type = 's'   # 文本别被 Excel 当公式
            written += 1

        merged = 0
        for (sr, sc, er, ec) in ranges:
            try:
                ws.merge_cells(start_row=sr + 1, start_column=sc + 1, end_row=er + 1, end_column=ec + 1)
                merged += 1
            except Exception as e:
                print(f'  ! merge skip {name} {sr},{sc}-{er},{ec}: {e}', file=sys.stderr)

        if width:
            for cc in range(1, int(d.get('cols', 0)) + 1):
                ws.column_dimensions[get_column_letter(cc)].width = width

        total_w += written; total_m += merged; total_drop += dropped
        print(f'  [{d.get("index", "?")}] {name}  {d.get("rows")}x{d.get("cols")}  '
              f'写入 {written} 格  合并 {merged}  覆盖丢弃 {dropped}')

    wb.save(out)
    print(f'saved {out}  {os.path.getsize(out)} 字节 | 表 {len(wb.sheetnames)} '
          f'| 格 {total_w} | 合并 {total_m} | 丢弃重复覆盖 {total_drop}')

if __name__ == '__main__':
    main()
