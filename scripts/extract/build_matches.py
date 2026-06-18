"""Build the group-fixture structure of prisma/seed/reference/matches.json from the
template's '2026 World Cup' sheet (rows 7-78 = matches 1-72): matchNo, kickoff
(Athens local -> UTC), home, away. Actual results are overlaid separately from the
monitoring PDF (the template's F/G cells are placeholder predictions, NOT actuals).
Re-running preserves any existing actualHome/actualAway/status already set."""
import json, os, datetime
from datetime import timedelta
import openpyxl

teams = {t["name"] for t in json.load(open("prisma/seed/reference/teams.json"))}

# Preserve previously-overlaid actuals if the file already exists.
prev = {}
path = "prisma/seed/reference/matches.json"
if os.path.exists(path):
    for m in json.load(open(path)):
        prev[m["matchNo"]] = m

wb = openpyxl.load_workbook("data/source/World Cup 2026_Final.xlsx", data_only=True, read_only=True)
ws = wb["2026 World Cup"]
out = []
for r in range(7, 79):
    no = int(ws.cell(row=r, column=1).value)
    date = ws.cell(row=r, column=3).value
    tm = ws.cell(row=r, column=4).value
    home = ws.cell(row=r, column=5).value
    away = ws.cell(row=r, column=8).value
    assert home in teams and away in teams, f"unknown team in match {no}: {home} / {away}"
    d = datetime.datetime.strptime(date, "%b %d, %Y").date() if isinstance(date, str) else date.date()
    local = datetime.datetime(d.year, d.month, d.day, tm.hour, tm.minute)
    utc = local - timedelta(hours=3)  # Athens = UTC+3 for the whole tournament
    p = prev.get(no, {})
    out.append({
        "matchNo": no, "stage": "GROUP",
        "kickoffUtc": utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "home": home, "away": away,
        "actualHome": p.get("actualHome"), "actualAway": p.get("actualAway"),
        "status": p.get("status", "SCHEDULED"),
    })

os.makedirs("prisma/seed/reference", exist_ok=True)
with open(path, "w") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"wrote {len(out)} fixtures; {sum(1 for m in out if m['status']=='FINISHED')} finished")
