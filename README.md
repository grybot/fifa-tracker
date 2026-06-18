# FIFA World Cup 2026 — Live Bet Tracker

A quirky, individually-accessible web app that tracks an office FIFA World Cup 2026 betting pool
**live** — recomputing every participant's standing as real match results arrive, rather than
waiting for the organizer's periodic PDF "monitoring sheet".

Participants' predictions are frozen at the first kickoff; the only moving input afterwards is the
actual tournament outcome, fed from a sports results API.

## Status

Design phase. See the design spec:

- [docs/superpowers/specs/2026-06-18-fifa-world-cup-tracker-design.md](docs/superpowers/specs/2026-06-18-fifa-world-cup-tracker-design.md)

## Source data

- `data/source/World Cup 2026_Final.xlsx` — the blank submission template.
- `data/source/World Cup 2026_Monitoring Sheet_260618.pdf` — the organizer's official snapshot
  (predictions, standings, bonus stats) used to seed frozen predictions.

## Stack (planned)

Next.js (App Router) · Prisma · Railway Postgres · API-Football · deployed on Railway.
