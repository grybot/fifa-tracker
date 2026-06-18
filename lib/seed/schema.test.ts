import { describe, it, expect } from "vitest";
import {
  TeamSchema, MatchSchema, ParticipantSchema, GroupPredictionSchema,
  KnockoutPredictionSchema, BonusPredictionSchema, TIERS,
} from "./schema";

describe("seed schemas", () => {
  it("accepts a valid team", () => {
    expect(() => TeamSchema.parse({ name: "Germany", code: "GER", group: "E", fifaRating: 1659, aliases: ["Germany"] })).not.toThrow();
  });
  it("rejects a team with an invalid group letter", () => {
    expect(() => TeamSchema.parse({ name: "X", group: "Z", aliases: [] })).toThrow();
  });
  it("accepts a finished match and a scheduled match", () => {
    expect(() => MatchSchema.parse({ matchNo: 1, stage: "GROUP", kickoffUtc: "2026-06-11T19:00:00Z", home: "Mexico", away: "South Africa", actualHome: 2, actualAway: 0, status: "FINISHED" })).not.toThrow();
    expect(() => MatchSchema.parse({ matchNo: 9, stage: "GROUP", kickoffUtc: "2026-06-14T00:00:00Z", home: "A", away: "B", actualHome: null, actualAway: null, status: "SCHEDULED" })).not.toThrow();
  });
  it("constrains knockout tier to the six values", () => {
    expect(TIERS).toEqual(["R32", "R16", "QF", "SF", "FINALIST", "CHAMPION"]);
    expect(() => KnockoutPredictionSchema.parse({ slug: "x", tier: "GROUP", team: "Y" })).toThrow();
  });
  it("accepts a participant and a group prediction", () => {
    expect(() => ParticipantSchema.parse({ name: "A B", displayName: "A B", company: "Heidmar", slug: "a-b", pdfRank: 5, pdfTotal: 49, seedStatus: "ok" })).not.toThrow();
    expect(() => GroupPredictionSchema.parse({ slug: "a-b", matchNo: 1, predHome: 3, predAway: 0, pdfPts: 1 })).not.toThrow();
  });
  it("accepts a bonus prediction with nullable fields", () => {
    expect(() => BonusPredictionSchema.parse({ slug: "a-b", topScorer: "MBAPPE Kylian", bestThird: "Egypt", bestScoringTeam: "Germany", worstTeam: "Curaçao" })).not.toThrow();
  });
});
