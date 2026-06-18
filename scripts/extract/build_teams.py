"""Build prisma/seed/reference/teams.json by merging the template's FIFA ratings
(db_fifarank = Settings!B19:C66) with group + FIFA code assignments read from the
monitoring PDF page 1 group tables. Fails loudly if a rated team is unmapped."""
import json, os
import openpyxl

# Group + 3-letter FIFA code per team, transcribed from monitoring PDF p1 group tables.
GROUP_CODE = {
    "Mexico": ("A", "MEX"), "Korea Republic": ("A", "KOR"), "Czech Republic": ("A", "CZE"), "South Africa": ("A", "RSA"),
    "Switzerland": ("B", "SUI"), "Canada": ("B", "CAN"), "Qatar": ("B", "QAT"), "Bosnia and Herzegovina": ("B", "BIH"),
    "Scotland": ("C", "SCO"), "Brazil": ("C", "BRA"), "Morocco": ("C", "MAR"), "Haiti": ("C", "HAI"),
    "United States": ("D", "USA"), "Australia": ("D", "AUS"), "Turkey": ("D", "TUR"), "Paraguay": ("D", "PAR"),
    "Germany": ("E", "GER"), "Ivory Coast": ("E", "CIV"), "Ecuador": ("E", "ECU"), "Curaçao": ("E", "CUW"),
    "Sweden": ("F", "SWE"), "Netherlands": ("F", "NED"), "Japan": ("F", "JPN"), "Tunisia": ("F", "TUN"),
    "Iran": ("G", "IRN"), "New Zealand": ("G", "NZL"), "Belgium": ("G", "BEL"), "Egypt": ("G", "EGY"),
    "Uruguay": ("H", "URU"), "Saudi Arabia": ("H", "KSA"), "Spain": ("H", "ESP"), "Cape Verde": ("H", "CPV"),
    "Norway": ("I", "NOR"), "France": ("I", "FRA"), "Senegal": ("I", "SEN"), "Iraq": ("I", "IRQ"),
    "Argentina": ("J", "ARG"), "Austria": ("J", "AUT"), "Jordan": ("J", "JOR"), "Algeria": ("J", "ALG"),
    "Colombia": ("K", "COL"), "Portugal": ("K", "POR"), "DR Congo": ("K", "COD"), "Uzbekistan": ("K", "UZB"),
    "England": ("L", "ENG"), "Ghana": ("L", "GHA"), "Panama": ("L", "PAN"), "Croatia": ("L", "CRO"),
}

wb = openpyxl.load_workbook("data/source/World Cup 2026_Final.xlsx", data_only=True, read_only=True)
ws = wb["Settings"]
teams, seen = [], set()
for r in range(19, 67):  # db_fifarank
    name = ws.cell(row=r, column=2).value
    rating = ws.cell(row=r, column=3).value
    if name is None:
        continue
    name = str(name).strip()
    if name in seen:
        continue
    seen.add(name)
    if name not in GROUP_CODE:
        raise SystemExit(f"Unmapped team (not in GROUP_CODE): {name!r}")
    group, code = GROUP_CODE[name]
    teams.append({"name": name, "code": code, "group": group,
                  "fifaRating": float(rating) if rating is not None else None,
                  "aliases": [name]})

missing = set(GROUP_CODE) - seen
if missing:
    raise SystemExit(f"Mapped teams missing from ratings: {sorted(missing)}")

teams.sort(key=lambda t: (t["group"], t["name"]))
os.makedirs("prisma/seed/reference", exist_ok=True)
with open("prisma/seed/reference/teams.json", "w") as f:
    json.dump(teams, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"wrote {len(teams)} teams")
