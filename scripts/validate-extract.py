"""Validate the extracted seed JSON against the PDF's own printed points.

Checks (iterate until they pass):
  1. Per-match: extracted pdfPts == groupPoints(pred, actual) for every
     (participant, FINISHED match).
  2. Per-player: sum(pdfPts) + 16*(bestScoringTeam==snapshot.highest)
     + 16*(worstTeam==snapshot.worst) == pdfTotal.
  3. Structural: 72 group preds each; 32/16/8/4/2/1 knockout picks per tier;
     all team names in teams.json; roster count == participant count.

Run:  python3 scripts/validate-extract.py
"""
import json
import os
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(ROOT, "prisma/seed")
REF = os.path.join(SEED, "reference")

TIER_COUNTS = {"R32": 32, "R16": 16, "QF": 8, "SF": 4, "FINALIST": 2, "CHAMPION": 1}


def load(p):
    return json.load(open(p))


def group_points(ph, pa, ah, aw):
    po = (ph > pa) - (ph < pa)
    ao = (ah > aw) - (ah < aw)
    if po != ao:
        return 0
    return 3 if (ph == ah and pa == aw) else 1


def main():
    participants = load(os.path.join(SEED, "participants.json"))
    gpreds = load(os.path.join(SEED, "group_predictions.json"))
    kpreds = load(os.path.join(SEED, "knockout_predictions.json"))
    bonus = load(os.path.join(SEED, "bonus_predictions.json"))
    matches = load(os.path.join(REF, "matches.json"))
    snapshot = load(os.path.join(REF, "bonus_actuals_snapshot.json"))
    teams = {t["name"] for t in load(os.path.join(REF, "teams.json"))}

    match_by_no = {m["matchNo"]: m for m in matches}
    finished = {
        m["matchNo"]: (m["actualHome"], m["actualAway"])
        for m in matches
        if m["status"] == "FINISHED" and m["actualHome"] is not None
    }
    bonus_by_slug = {b["slug"]: b for b in bonus}

    # ---------- 1. per-match -------------------------------------------------
    per_match_mismatches = []
    preds_by_slug = defaultdict(list)
    for p in gpreds:
        preds_by_slug[p["slug"]].append(p)
    for p in gpreds:
        if p["matchNo"] not in finished:
            continue
        ah, aw = finished[p["matchNo"]]
        expect = group_points(p["predHome"], p["predAway"], ah, aw)
        if p.get("pdfPts") is not None and p["pdfPts"] != expect:
            per_match_mismatches.append(
                (p["slug"], p["matchNo"], p["predHome"], p["predAway"], ah, aw,
                 p["pdfPts"], expect)
            )

    # ---------- 2. per-player total -----------------------------------------
    reconciled = 0
    total_players = 0
    player_fail = []
    for pt in participants:
        slug = pt["slug"]
        pdf_total = pt.get("pdfTotal")
        if pdf_total is None:
            player_fail.append((slug, None, None, "no pdfTotal"))
            continue
        total_players += 1
        s = 0
        for p in preds_by_slug[slug]:
            if p["matchNo"] in finished and p.get("pdfPts") is not None:
                s += p["pdfPts"]
        b = bonus_by_slug.get(slug, {})
        # The PDF awards 16 for each SETTLED bonus whose pick matches the actual.
        if snapshot.get("highestScoringTeam") and b.get("bestScoringTeam") == snapshot["highestScoringTeam"]:
            s += 16
        if snapshot.get("worstTeam") and b.get("worstTeam") == snapshot["worstTeam"]:
            s += 16
        if snapshot.get("bestThird") and b.get("bestThird") == snapshot["bestThird"]:
            s += 16
        if snapshot.get("topScorer") and b.get("topScorer") == snapshot["topScorer"]:
            s += 16
        if s == pdf_total:
            reconciled += 1
        else:
            player_fail.append((slug, s, pdf_total, f"diff {s - pdf_total}"))

    # ---------- 3. structural ------------------------------------------------
    gcount = defaultdict(int)
    for p in gpreds:
        gcount[p["slug"]] += 1
    bad_group_count = [(s, n) for s, n in gcount.items() if n != 72]

    kcount = defaultdict(lambda: defaultdict(int))
    for k in kpreds:
        kcount[k["slug"]][k["tier"]] += 1
    bad_ko = []
    slugs = {pt["slug"] for pt in participants}
    for s in slugs:
        for tier, want in TIER_COUNTS.items():
            got = kcount[s][tier]
            if got != want:
                bad_ko.append((s, tier, got, want))

    unknown_teams = set()
    for k in kpreds:
        if k["team"] not in teams:
            unknown_teams.add(k["team"])
    for m in matches:
        if m["home"] not in teams:
            unknown_teams.add(m["home"])
        if m["away"] not in teams:
            unknown_teams.add(m["away"])
    for b in bonus:
        for f in ("bestScoringTeam", "worstTeam"):
            if b.get(f) and b[f] not in teams:
                unknown_teams.add(b[f])

    # ---------- report -------------------------------------------------------
    print("=" * 70)
    print(f"RECONCILED {reconciled}/{total_players} players on per-player total")
    print("=" * 70)
    print(f"[1] per-match mismatches: {len(per_match_mismatches)}")
    for r in per_match_mismatches[:40]:
        print(f"    {r[0]:30s} m{r[1]:<3} pred {r[2]}-{r[3]} act {r[4]}-{r[5]} "
              f"pdfPts={r[6]} expect={r[7]}")
    if len(per_match_mismatches) > 40:
        print(f"    ... and {len(per_match_mismatches)-40} more")

    print(f"[2] per-player total failures: {len(player_fail)}")
    for r in player_fail[:60]:
        print(f"    {r[0]:30s} computed={r[1]} pdfTotal={r[2]} ({r[3]})")

    print(f"[3] structural:")
    print(f"    participants: {len(participants)}  (group preds slugs: {len(gcount)})")
    print(f"    group!=72:    {len(bad_group_count)} -> {bad_group_count[:10]}")
    print(f"    knockout-count violations: {len(bad_ko)}")
    seen = defaultdict(list)
    for s, tier, got, want in bad_ko:
        seen[s].append(f"{tier}={got}/{want}")
    for s, v in list(seen.items())[:30]:
        print(f"      {s:30s} {', '.join(v)}")
    if len(seen) > 30:
        print(f"      ... and {len(seen)-30} more players")
    print(f"    unknown team names: {len(unknown_teams)} -> {sorted(unknown_teams)[:20]}")
    print(f"    finished matches: {len(finished)}")

    ok = (
        reconciled == total_players
        and not per_match_mismatches
        and not bad_group_count
        and not bad_ko
        and not unknown_teams
    )
    print("=" * 70)
    print("RESULT:", "ALL CHECKS PASS" if ok else "FAILURES REMAIN")
    return ok


if __name__ == "__main__":
    main()
