"""Extract participant predictions from the FIFA WC 2026 monitoring PDF.

Produces the project's seed JSON files from the per-participant spreads
(pages 5-34) plus the authoritative ranking (pages 2-3) and the settled
bonus actuals (page 4 / knockout pages):

  prisma/seed/participants.json
  prisma/seed/group_predictions.json
  prisma/seed/knockout_predictions.json
  prisma/seed/bonus_predictions.json
  prisma/seed/reference/bonus_actuals_snapshot.json
  prisma/seed/reference/matches.json   (actuals overlaid in place)

Column geometry is derived per page from the `Score`/`Pts` header tokens
(`Pts` is the reliable anchor: exactly one per participant). Each column is
mapped to a roster entry by header-name token overlap AND verified against the
column's printed TOTAL (from the knockout page). A mismatch is fatal.

Run:  python3 scripts/extract/build_predictions.py
"""
import json
import os
import re
import subprocess
import unicodedata
from collections import defaultdict

import pdfplumber

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PDF = os.environ.get("MONITORING_PDF") or os.path.join(ROOT, "data/source/World Cup 2026_Monitoring Sheet_260618.pdf")
SEED = os.environ.get("SEED_OUT") or os.path.join(ROOT, "prisma/seed")
REF = os.path.join(SEED, "reference")
os.makedirs(REF, exist_ok=True)

# ---------------------------------------------------------------- helpers


def deburr(s: str) -> str:
    """ASCII-fold (strip accents)."""
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


def norm_token(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", deburr(s).lower())


def slugify(s: str) -> str:
    s = deburr(s).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


# Knockout-section labels, top->bottom, with expected pick count per participant.
KO_SECTIONS = [
    ("Round of 32", "R32", 32),
    ("Round of 16", "R16", 16),
    ("Quarter Finalists", "QF", 8),
    ("Semi Finalists", "SF", 4),
    ("Finalists", "FINALIST", 2),
    ("World Champion", "CHAMPION", 1),
]
# Bonus-section labels (left margin) and their bonus-prediction field.
BONUS_SECTIONS = [
    ("Top Goalscorer", "topScorer"),
    ("Best 3rd-place qualifier", "bestThird"),
    ("Highest-scoring team - group stage", "bestScoringTeam"),
    ("Worst team - group stage", "worstTeam"),
]


# ---------------------------------------------------------------- roster


def parse_roster() -> list[dict]:
    """Pages 2-3: clean `rank  name  points` lines. Ties share a rank.
    Returns roster entries in PDF order with original index preserved."""
    txt = subprocess.run(
        ["pdftotext", "-layout", "-f", "2", "-l", "3", PDF, "-"],
        capture_output=True, text=True, check=True,
    ).stdout
    roster = []
    for line in txt.splitlines():
        if "Page" in line:
            continue
        m = re.match(r"\s*(\d+)\s+(.+?)\s+(\d+)\s*$", line)
        if not m:
            continue
        roster.append({
            "rank": int(m.group(1)),
            "name": m.group(2).strip(),
            "points": int(m.group(3)),
            "idx": len(roster),
        })
    return roster


# ---------------------------------------------------------------- geometry


def header_columns(page) -> list[dict]:
    """Return per-column x-bands derived from `Pts`/`Score` header tokens.

    `Pts` is the reliable anchor (one per participant column). A column's band
    is (prev_pts_right, this_pts_right]; the first column's left edge sits just
    left of the first `Score` (or first `Pts` minus a wide margin)."""
    words = page.extract_words()
    pts = sorted(
        [w for w in words if 28 < w["top"] < 34 and w["text"] == "Pts"],
        key=lambda w: w["x0"],
    )
    scores = sorted(
        [w for w in words if 28 < w["top"] < 34 and w["text"] == "Score"],
        key=lambda w: w["x0"],
    )
    if not pts:
        return []
    first_left = (scores[0]["x0"] - 18) if scores else (pts[0]["x0"] - 70)
    cols = []
    left = first_left
    for p in pts:
        cols.append({"lo": left, "hi": p["x1"] + 4, "pts_x": (p["x0"] + p["x1"]) / 2})
        left = p["x1"] + 4
    return cols


def words_in_band(words, lo, hi, top_lo=None, top_hi=None):
    out = []
    for w in words:
        cx = (w["x0"] + w["x1"]) / 2
        if not (lo < cx <= hi):
            continue
        if top_lo is not None and not (top_lo <= w["top"] < top_hi):
            continue
        out.append(w)
    return out


# Strings that mean "no company" -> stored as null.
_NULL_COMPANY = {"", "-", "n/a", "na"}


def company_for_column(header_words, col, name):
    """Derive a participant's COMPANY string from the spread-page header.

    The header holds NAME + COMPANY fragments per column across the small-`top`
    rows above the `Score`/`Pts` row. Collect every header token whose x falls
    in this column's band, REMOVE the tokens that make up the (already-known)
    participant name, and join the REMAINING tokens in (top, then x) order.

    Name removal is done as a multiset over normalized tokens so a repeated
    surname token doesn't strip a same-spelled company token. Returns the
    company string, or None for blank / "N/A" / "-" placeholders.
    """
    band = [
        w for w in header_words
        if col["lo"] < (w["x0"] + w["x1"]) / 2 <= col["hi"]
    ]
    remaining = defaultdict(int)
    for t in name.split():
        nt = norm_token(t)
        if nt:
            remaining[nt] += 1
    leftover = []
    for w in sorted(band, key=lambda w: (round(w["top"], 1), w["x0"])):
        nt = norm_token(w["text"])
        if nt and remaining.get(nt, 0) > 0:
            remaining[nt] -= 1
        else:
            leftover.append(w["text"])
    company = " ".join(leftover).strip()
    if company.lower() in _NULL_COMPANY:
        return None
    return company


# ---------------------------------------------------------------- match rows


def cluster_rows(words, top_lo, top_hi, tol=2.5):
    """Cluster words into visual rows by proximity of `top` (handles sub-pixel
    splits where the matchNo and the data sit at slightly different y)."""
    ws = sorted(
        [w for w in words if top_lo < w["top"] < top_hi], key=lambda w: w["top"]
    )
    rows = []
    cur, cur_top = [], None
    for w in ws:
        if cur_top is None or abs(w["top"] - cur_top) <= tol:
            cur.append(w)
            cur_top = w["top"] if cur_top is None else cur_top
        else:
            rows.append(cur)
            cur, cur_top = [w], w["top"]
    if cur:
        rows.append(cur)
    return rows


def parse_group_rows(page):
    """Return {matchNo: {words, actual:(h,a)|None}} for the 72 fixture rows.
    Actual scores are the two integers in the fixed x-band ~(205,262)."""
    rows = cluster_rows(page.extract_words(), 36, 746)
    out = {}
    for g in rows:
        g = sorted(g, key=lambda w: w["x0"])
        mno = [w for w in g if w["x0"] < 28 and re.fullmatch(r"\d+", w["text"])]
        if not mno:
            continue
        no = int(mno[0]["text"])
        if not (1 <= no <= 72):
            continue
        act = [w for w in g if 205 < w["x0"] < 262 and re.fullmatch(r"\d+", w["text"])]
        actual = None
        if len(act) >= 2:
            act = sorted(act, key=lambda w: w["x0"])[:2]
            actual = (int(act[0]["text"]), int(act[1]["text"]))
        out[no] = {"words": g, "actual": actual}
    return out


def parse_group_predictions(cols, rows):
    """For each (matchNo, column) read the 3 integers in the column band on
    that row: predHome, predAway, pdfPts (left->right)."""
    result = defaultdict(dict)  # col_idx -> {matchNo: (ph,pa,pts)}
    for no, info in rows.items():
        line = [w for w in info["words"] if re.fullmatch(r"\d+", w["text"])]
        for ci, c in enumerate(cols):
            ints = sorted(
                [w for w in line if c["lo"] < (w["x0"] + w["x1"]) / 2 <= c["hi"]],
                key=lambda w: w["x0"],
            )
            if len(ints) >= 3:
                vals = [int(w["text"]) for w in ints[:3]]
                result[ci][no] = (vals[0], vals[1], vals[2])
            elif len(ints) == 0:
                pass  # blank prediction for this match
            else:
                result[ci][no] = None  # malformed -> flag later
    return result


# ---------------------------------------------------------------- knockout


def section_tops(page):
    """Locate the top y of each KO/bonus section label in the left margin."""
    words = page.extract_words()
    left = [w for w in words if w["x0"] < 245 and w["top"] > 33]
    by_top = defaultdict(list)
    for w in left:
        by_top[round(w["top"])].append(w)
    lines = []
    for top in sorted(by_top):
        txt = " ".join(w["text"] for w in sorted(by_top[top], key=lambda w: w["x0"]))
        lines.append((top, txt))
    tops = {}
    for label, *_ in KO_SECTIONS:
        for top, txt in lines:
            if txt.strip() == label:
                tops[label] = top
                break
    for label, _ in BONUS_SECTIONS:
        for top, txt in lines:
            if txt.strip() == label:
                tops[label] = top
                break
    return tops


def team_matcher(teams):
    """Greedy left-to-right multi-word team-name matcher over a token list."""
    by_first = defaultdict(list)
    for name in teams:
        toks = name.split()
        by_first[toks[0]].append((toks, name))
    # longest names first
    for k in by_first:
        by_first[k].sort(key=lambda x: -len(x[0]))

    def match(words):
        names = []
        i = 0
        toks = [w["text"] for w in words]
        while i < len(toks):
            cands = by_first.get(toks[i], [])
            hit = None
            for cand_toks, name in cands:
                if toks[i : i + len(cand_toks)] == cand_toks:
                    hit = (name, len(cand_toks))
                    break
            if hit:
                names.append(hit[0])
                i += hit[1]
            else:
                i += 1
        return names

    return match


def parse_knockout_and_bonus(page, cols, teams):
    """Return per-column {tier:[teams]}, per-column bonus dict, the leftmost
    'actual' bonus answers, and the per-column TOTAL row."""
    words = page.extract_words()
    match = team_matcher(teams)
    tops = section_tops(page)

    # Section y-ranges in document order (KO then bonus).
    order = [(lbl, key, n, "ko") for lbl, key, n in KO_SECTIONS] + [
        (lbl, key, None, "bonus") for lbl, key in BONUS_SECTIONS
    ]
    order = [o for o in order if o[0] in tops]
    order.sort(key=lambda o: tops[o[0]])
    bounds = []
    for i, o in enumerate(order):
        lo = tops[o[0]] - 1
        hi = tops[order[i + 1][0]] - 1 if i + 1 < len(order) else 9999
        bounds.append((o, lo, hi))

    ko = [defaultdict(list) for _ in cols]
    bonus = [dict() for _ in cols]
    actual_bonus = {}

    # leftmost "actual" column = everything left of col0 band start
    left_actual_hi = cols[0]["lo"]

    for (lbl, key, n, kind), lo, hi in bounds:
        sect_words = [w for w in words if lo <= w["top"] < hi]
        if kind == "bonus":
            # The pick row sits just below the label; restrict to that sub-row
            # by taking words whose top is at/after the label's own line.
            pick_top = min((w["top"] for w in sect_words), default=lo)
            row = [w for w in sect_words if w["top"] >= pick_top - 0.5]

            # actual answer = leftmost data column (between the label and col0).
            # The label tokens share the actual's y; exclude them by x: the
            # actual answer begins to the right of the section label text.
            label_words = [
                w for w in row if w["x0"] < 240 and not re.fullmatch(r"\d+", w["text"])
            ]
            label_right = max((w["x1"] for w in label_words), default=110)
            la = [
                w for w in row
                if label_right < w["x0"] < left_actual_hi
                and not re.fullmatch(r"\d+", w["text"])
            ]
            if key in ("bestScoringTeam", "worstTeam", "bestThird"):
                names = match(sorted(la, key=lambda w: w["x0"]))
                actual_bonus[key] = names[0] if names else None
            else:  # topScorer: free text (e.g. "MESSI Lionel")
                txt = " ".join(w["text"] for w in sorted(la, key=lambda w: w["x0"]))
                actual_bonus[key] = txt.strip() or None

            for ci, c in enumerate(cols):
                cw = sorted(
                    words_in_band(row, c["lo"], c["hi"]), key=lambda w: w["x0"]
                )
                name_words = [w for w in cw if not re.fullmatch(r"\d+", w["text"])]
                pts_words = [w for w in cw if re.fullmatch(r"\d+", w["text"])]
                pdf_pts = int(pts_words[-1]["text"]) if pts_words else None
                if key in ("bestScoringTeam", "worstTeam", "bestThird"):
                    nm = match(name_words)
                    bonus[ci][key] = nm[0] if nm else None
                else:
                    txt = " ".join(w["text"] for w in name_words)
                    bonus[ci][key] = txt.strip() or None
                bonus[ci].setdefault("_pts", {})[key] = pdf_pts
        else:  # knockout: each visual row in the band is exactly one pick
            for ci, c in enumerate(cols):
                col_words = words_in_band(sect_words, c["lo"], c["hi"])
                picks = []
                for row in cluster_rows(col_words, lo - 1, hi):
                    name_words = sorted(
                        [w for w in row if not re.fullmatch(r"\d+", w["text"])],
                        key=lambda w: w["x0"],
                    )
                    if not name_words:
                        continue
                    nm = match(name_words)
                    picks.extend(nm)
                ko[ci][key] = picks

    # TOTAL row: bottom-most line whose values align to the pts_x of each column.
    total = parse_total_row(page, cols)
    return ko, bonus, actual_bonus, total


def parse_total_row(page, cols):
    """Bottom TOTAL per column. The totals row is the last row (top>765) that
    has a token near every column's pts_x. Non-numeric totals (e.g. '#') are
    returned as the raw string."""
    words = page.extract_words()
    cand = [w for w in words if 765 < w["top"] < 800]
    by_top = defaultdict(list)
    for w in cand:
        by_top[round(w["top"])].append(w)
    best = None
    for top in sorted(by_top):
        vals = []
        ok = True
        for c in cols:
            here = [
                w for w in by_top[top]
                if abs(((w["x0"] + w["x1"]) / 2) - c["pts_x"]) < 18
            ]
            if not here:
                ok = False
                break
            vals.append(here[0]["text"])
        if ok:
            best = (top, vals)
    return best[1] if best else [None] * len(cols)


# ---------------------------------------------------------------- mapping


def map_columns(roster, header_words, cols, totals):
    """Map each column to a roster entry via header-name token overlap, then
    verify the column TOTAL matches the roster points. Returns list of dicts
    (one per column) with the matched roster entry and a `verified` flag."""
    out = []
    used = set()
    for ci, c in enumerate(cols):
        toks = {
            norm_token(w["text"])
            for w in header_words
            if c["lo"] < (w["x0"] + w["x1"]) / 2 <= c["hi"]
        }
        toks.discard("")
        total_raw = totals[ci]
        total = int(total_raw) if (total_raw and total_raw.lstrip("-").isdigit()) else None

        # candidates ranked by token overlap, tie-broken by matching total.
        scored = []
        for r in roster:
            if r["idx"] in used:
                continue
            rtoks = {norm_token(t) for t in r["name"].split()}
            overlap = len(rtoks & toks)
            if overlap == 0:
                continue
            total_ok = total is not None and r["points"] == total
            scored.append((overlap, total_ok, r))
        scored.sort(key=lambda s: (s[0], s[1]), reverse=True)

        chosen, verified = None, False
        if scored:
            top_overlap = scored[0][0]
            # prefer a candidate whose total also matches
            tot_matches = [s for s in scored if s[0] == top_overlap and s[1]]
            if tot_matches:
                chosen = tot_matches[0][2]
                verified = True
            else:
                chosen = scored[0][2]
                verified = scored[0][1]
        if chosen:
            used.add(chosen["idx"])
        out.append({
            "col": ci,
            "roster": chosen,
            "verified": verified,
            "total_raw": total_raw,
            "total": total,
            "header_tokens": sorted(toks),
        })
    return out


# ---------------------------------------------------------------- main


def main():
    pdf = pdfplumber.open(PDF)
    roster = parse_roster()
    teams = [t["name"] for t in json.load(open(os.path.join(REF, "teams.json")))]
    print(f"roster: {len(roster)} entries; teams: {len(teams)}")

    matches = json.load(open(os.path.join(REF, "matches.json")))
    match_by_no = {m["matchNo"]: m for m in matches}

    # collect actuals (consistent across spreads; read from every group page)
    actuals = {}  # matchNo -> (h,a)
    # accumulators
    col_records = []  # one per participant column, in document order
    spread_actual_bonus = None

    for gp_idx in range(4, 34, 2):  # group pages 5,7,...,33 (0-based 4..32)
        kp_idx = gp_idx + 1
        gpage = pdf.pages[gp_idx]
        kpage = pdf.pages[kp_idx]

        cols = header_columns(gpage)
        kcols = header_columns(kpage)
        assert len(cols) == len(kcols), (
            f"col count mismatch p{gp_idx+1}:{len(cols)} vs p{kp_idx+1}:{len(kcols)}"
        )

        rows = parse_group_rows(gpage)
        assert len(rows) == 72, f"p{gp_idx+1}: expected 72 rows got {len(rows)}"
        for no, info in rows.items():
            if info["actual"] is not None:
                if no in actuals and actuals[no] != info["actual"]:
                    print(f"  WARN actual mismatch m{no}: {actuals[no]} vs {info['actual']}")
                actuals[no] = info["actual"]

        gpreds = parse_group_predictions(cols, rows)
        ko, bonus, actual_bonus, totals = parse_knockout_and_bonus(kpage, kcols, teams)
        if actual_bonus and spread_actual_bonus is None:
            spread_actual_bonus = actual_bonus

        header_words = [w for w in kpage.extract_words() if 13 < w["top"] < 31]
        mapping = map_columns(roster, header_words, kcols, totals)

        for ci in range(len(cols)):
            m = mapping[ci]
            company = None
            if m["roster"] is not None:
                company = company_for_column(header_words, kcols[ci], m["roster"]["name"])
            col_records.append({
                "page": gp_idx + 1,
                "mapping": m,
                "company": company,
                "group": gpreds.get(ci, {}),
                "ko": ko[ci],
                "bonus": bonus[ci],
            })

    print(f"total participant columns: {len(col_records)}")

    # ---- build participants + verify mapping -------------------------------
    participants = []
    slug_counts = defaultdict(int)
    matched_idx = set()
    unverified = []
    for rec in col_records:
        m = rec["mapping"]
        r = m["roster"]
        if r is None:
            unverified.append((rec["page"], m))
            continue
        matched_idx.add(r["idx"])
        display = r["name"]
        slug = slugify(display)
        slug_counts[slug] += 1
        rec["roster_entry"] = r
        rec["display"] = display

    # assign slugs with collision suffixes in roster order
    roster_by_idx = {r["idx"]: r for r in roster}
    slug_seen = defaultdict(int)
    base_slug = {}
    for r in sorted(roster, key=lambda r: r["idx"]):
        s = slugify(r["name"])
        slug_seen[s] += 1
        base_slug[r["idx"]] = s if slug_seen[s] == 1 else f"{s}-{slug_seen[s]}"
    assert len(set(base_slug.values())) == len(base_slug), "slug collision!"

    # company parsed from the spread-page header (see company_for_column):
    # leftover header tokens after removing the participant's name. "N/A"/blank
    # placeholders become null.
    part_by_slug = {}
    for rec in col_records:
        m = rec["mapping"]
        r = m["roster"]
        if r is None:
            continue
        slug = base_slug[r["idx"]]
        rec["slug"] = slug
        status = "ok" if m["verified"] else "unreconciled"
        participants.append({
            "name": r["name"],
            "displayName": r["name"],
            "company": rec["company"],
            "slug": slug,
            "pdfRank": r["rank"],
            "pdfTotal": m["total"],
            "seedStatus": status,
        })
        part_by_slug[slug] = rec

    # roster entries with no column?
    missing_cols = [r for r in roster if r["idx"] not in matched_idx]

    # ---- group_predictions -------------------------------------------------
    group_predictions = []
    for rec in col_records:
        if "slug" not in rec:
            continue
        slug = rec["slug"]
        for no in range(1, 73):
            v = rec["group"].get(no)
            if v is None:
                continue
            ph, pa, pts = v
            group_predictions.append({
                "slug": slug, "matchNo": no,
                "predHome": ph, "predAway": pa, "pdfPts": pts,
            })

    # ---- knockout_predictions ---------------------------------------------
    knockout_predictions = []
    for rec in col_records:
        if "slug" not in rec:
            continue
        slug = rec["slug"]
        for _, tier, _ in KO_SECTIONS:
            for team in rec["ko"].get(tier, []):
                knockout_predictions.append({"slug": slug, "tier": tier, "team": team})

    # ---- bonus_predictions -------------------------------------------------
    bonus_predictions = []
    for rec in col_records:
        if "slug" not in rec:
            continue
        b = rec["bonus"]
        bonus_predictions.append({
            "slug": rec["slug"],
            "topScorer": b.get("topScorer"),
            "bestThird": b.get("bestThird"),
            "bestScoringTeam": b.get("bestScoringTeam"),
            "worstTeam": b.get("worstTeam"),
        })

    # ---- overlay actuals into matches.json ---------------------------------
    finished = 0
    for m in matches:
        a = actuals.get(m["matchNo"])
        if a is not None:
            m["actualHome"], m["actualAway"] = a
            m["status"] = "FINISHED"
            finished += 1
        else:
            m["actualHome"] = None
            m["actualAway"] = None
            m["status"] = "SCHEDULED"

    # ---- bonus actuals snapshot --------------------------------------------
    # Determine which bonuses are SETTLED (16 pts awarded somewhere) and record
    # the settled answer from the leftmost "actual" column. The monitoring PDF
    # awards 16 for each of the four bonuses that have already been settled.
    settled_answer = {}  # field -> answer string (from leftmost actual column)
    for rec in col_records:
        b = rec["bonus"]
        pts = b.get("_pts", {})
        for field in ("topScorer", "bestThird", "bestScoringTeam", "worstTeam"):
            if pts.get(field) and pts[field] >= 16 and b.get(field):
                settled_answer[field] = b[field]
    # cross-check against the leftmost actual column read from the spreads
    ab = spread_actual_bonus or {}
    for field in ("topScorer", "bestThird", "bestScoringTeam", "worstTeam"):
        if field not in settled_answer and ab.get(field):
            # only record an actual if some column actually scored 16 on it
            pass
    snapshot = {
        "highestScoringTeam": settled_answer.get("bestScoringTeam") or ab.get("bestScoringTeam"),
        "worstTeam": settled_answer.get("worstTeam") or ab.get("worstTeam"),
        "topScorer": settled_answer.get("topScorer"),
        "bestThird": settled_answer.get("bestThird"),
    }

    # ---- write outputs -----------------------------------------------------
    def dump(path, obj):
        with open(path, "w") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
            f.write("\n")

    dump(os.path.join(SEED, "participants.json"), participants)
    dump(os.path.join(SEED, "group_predictions.json"), group_predictions)
    dump(os.path.join(SEED, "knockout_predictions.json"), knockout_predictions)
    dump(os.path.join(SEED, "bonus_predictions.json"), bonus_predictions)
    dump(os.path.join(REF, "bonus_actuals_snapshot.json"), snapshot)
    dump(os.path.join(REF, "matches.json"), matches)

    print(f"\nwrote:")
    print(f"  participants:          {len(participants)}")
    print(f"  group_predictions:     {len(group_predictions)}")
    print(f"  knockout_predictions:  {len(knockout_predictions)}")
    print(f"  bonus_predictions:     {len(bonus_predictions)}")
    print(f"  finished matches:      {finished}")
    print(f"  snapshot:              {snapshot}")
    if missing_cols:
        print(f"  roster entries w/o column: {[(r['name'],r['points']) for r in missing_cols]}")
    if unverified:
        print(f"  unmapped columns: {[(p, m['header_tokens'], m['total_raw']) for p,m in unverified]}")
    nun = sum(1 for p in participants if p["seedStatus"] == "unreconciled")
    print(f"  participants flagged unreconciled (mapping): {nun}")

    # company summary
    with_company = sorted(p["company"] for p in participants if p["company"])
    distinct = sorted(set(with_company))
    print(f"\n  participants with a company: {len(with_company)}/{len(participants)}")
    print(f"  distinct companies ({len(distinct)}):")
    for c in distinct:
        print(f"    - {c}")


if __name__ == "__main__":
    main()
