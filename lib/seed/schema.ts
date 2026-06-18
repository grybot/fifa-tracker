import { z } from "zod";

export const GROUPS = ["A","B","C","D","E","F","G","H","I","J","K","L"] as const;
export const TIERS = ["R32","R16","QF","SF","FINALIST","CHAMPION"] as const;
export type Tier = (typeof TIERS)[number];

export const TeamSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  group: z.enum(GROUPS).optional(),
  fifaRating: z.number().optional(),
  aliases: z.array(z.string()).default([]),
});

export const MatchSchema = z.object({
  matchNo: z.number().int().positive(),
  stage: z.literal("GROUP"),
  kickoffUtc: z.string().datetime(),
  home: z.string().min(1),
  away: z.string().min(1),
  actualHome: z.number().int().nonnegative().nullable(),
  actualAway: z.number().int().nonnegative().nullable(),
  status: z.enum(["SCHEDULED","LIVE","FINISHED","VOID"]),
});

export const ParticipantSchema = z.object({
  name: z.string().min(1),
  displayName: z.string().min(1),
  company: z.string().nullable().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  pdfRank: z.number().int().positive().nullable().optional(),
  pdfTotal: z.number().int().nonnegative().nullable().optional(),
  seedStatus: z.enum(["ok","unreconciled"]).default("ok"),
});

export const GroupPredictionSchema = z.object({
  slug: z.string(),
  matchNo: z.number().int().positive(),
  predHome: z.number().int().nonnegative(),
  predAway: z.number().int().nonnegative(),
  pdfPts: z.number().int().nonnegative().nullable().optional(),
});

export const KnockoutPredictionSchema = z.object({
  slug: z.string(),
  tier: z.enum(TIERS),
  team: z.string().min(1),
});

export const BonusPredictionSchema = z.object({
  slug: z.string(),
  topScorer: z.string().nullable(),
  bestThird: z.string().nullable(),
  bestScoringTeam: z.string().nullable(),
  worstTeam: z.string().nullable(),
});

export const BonusActualsSnapshotSchema = z.object({
  highestScoringTeam: z.string().nullable(),
  worstTeam: z.string().nullable(),
  topScorer: z.string().nullable(),
  bestThird: z.string().nullable(),
});

export type Team = z.infer<typeof TeamSchema>;
export type Match = z.infer<typeof MatchSchema>;
export type Participant = z.infer<typeof ParticipantSchema>;
export type GroupPrediction = z.infer<typeof GroupPredictionSchema>;
export type KnockoutPrediction = z.infer<typeof KnockoutPredictionSchema>;
export type BonusPrediction = z.infer<typeof BonusPredictionSchema>;
export type BonusActualsSnapshot = z.infer<typeof BonusActualsSnapshotSchema>;
