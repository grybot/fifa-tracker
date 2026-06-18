import json, sys
import openpyxl

wb = openpyxl.load_workbook(
    "data/source/World Cup 2026_Final.xlsx", data_only=True, read_only=True)
ws = wb["Settings"]
rows = []
for r in range(19, 67):  # db_fifarank = Settings!B19:C66
    name = ws.cell(row=r, column=2).value   # B
    rating = ws.cell(row=r, column=3).value # C
    if name is None:
        continue
    rows.append({"name": str(name).strip(), "fifaRating": float(rating) if rating is not None else None})
json.dump(rows, sys.stdout, ensure_ascii=False, indent=2)
