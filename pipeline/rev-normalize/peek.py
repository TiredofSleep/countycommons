import sys, openpyxl
f = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 8
sheet = sys.argv[3] if len(sys.argv) > 3 else None
wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
for ws in wb.worksheets:
    if sheet and ws.title != sheet: continue
    print('== SHEET', ws.title, ws.max_row, ws.max_column)
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i >= n: break
        print([c for c in row][:40])
