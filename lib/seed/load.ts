import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TeamSchema, MatchSchema, ParticipantSchema, GroupPredictionSchema,
  KnockoutPredictionSchema, BonusPredictionSchema, BonusActualsSnapshotSchema,
} from "./schema";
import { z } from "zod";

const dir = join(process.cwd(), "prisma", "seed");
const readJson = (p: string) => JSON.parse(readFileSync(join(dir, p), "utf8"));
const arr = <T>(schema: z.ZodType<T>, p: string): T[] => z.array(schema).parse(readJson(p));

export function loadSeed() {
  return {
    teams: arr(TeamSchema, "reference/teams.json"),
    matches: arr(MatchSchema, "reference/matches.json"),
    bonusSnapshot: BonusActualsSnapshotSchema.parse(readJson("reference/bonus_actuals_snapshot.json")),
    participants: arr(ParticipantSchema, "participants.json"),
    groupPreds: arr(GroupPredictionSchema, "group_predictions.json"),
    knockoutPreds: arr(KnockoutPredictionSchema, "knockout_predictions.json"),
    bonusPreds: arr(BonusPredictionSchema, "bonus_predictions.json"),
  };
}
