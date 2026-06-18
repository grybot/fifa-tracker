-- CreateEnum
CREATE TYPE "MatchStage" AS ENUM ('GROUP', 'R32', 'R16', 'QF', 'SF', 'FINAL', 'THIRD');

-- CreateEnum
CREATE TYPE "PredictionTier" AS ENUM ('R32', 'R16', 'QF', 'SF', 'FINALIST', 'CHAMPION');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('SCHEDULED', 'LIVE', 'FINISHED', 'VOID');

-- CreateEnum
CREATE TYPE "DecidedBy" AS ENUM ('REGULAR', 'EXTRA_TIME', 'PENALTIES');

-- CreateTable
CREATE TABLE "Team" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "group" TEXT,
    "fifaRating" DOUBLE PRECISION,
    "aliases" TEXT[],

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Participant" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "companyId" INTEGER,
    "pdfRank" INTEGER,
    "pdfTotal" INTEGER,
    "seedStatus" TEXT NOT NULL DEFAULT 'ok',

    CONSTRAINT "Participant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" SERIAL NOT NULL,
    "externalId" TEXT,
    "stage" "MatchStage" NOT NULL,
    "matchNo" INTEGER,
    "kickoffUtc" TIMESTAMP(3) NOT NULL,
    "homeTeamId" INTEGER NOT NULL,
    "awayTeamId" INTEGER NOT NULL,
    "homeGoals" INTEGER,
    "awayGoals" INTEGER,
    "status" "MatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "decidedBy" "DecidedBy",
    "winnerTeamId" INTEGER,
    "advancedTeamId" INTEGER,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupPrediction" (
    "participantId" INTEGER NOT NULL,
    "matchId" INTEGER NOT NULL,
    "predHome" INTEGER NOT NULL,
    "predAway" INTEGER NOT NULL,
    "pdfPts" INTEGER,

    CONSTRAINT "GroupPrediction_pkey" PRIMARY KEY ("participantId","matchId")
);

-- CreateTable
CREATE TABLE "KnockoutPrediction" (
    "participantId" INTEGER NOT NULL,
    "tier" "PredictionTier" NOT NULL,
    "teamId" INTEGER NOT NULL,

    CONSTRAINT "KnockoutPrediction_pkey" PRIMARY KEY ("participantId","tier","teamId")
);

-- CreateTable
CREATE TABLE "BonusPrediction" (
    "participantId" INTEGER NOT NULL,
    "topScorerPlayerId" INTEGER,
    "topScorerName" TEXT,
    "bestThirdTeamId" INTEGER,
    "bestScoringTeamId" INTEGER,
    "worstTeamId" INTEGER,

    CONSTRAINT "BonusPrediction_pkey" PRIMARY KEY ("participantId")
);

-- CreateTable
CREATE TABLE "GroupStanding" (
    "teamId" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "played" INTEGER NOT NULL,
    "won" INTEGER NOT NULL,
    "draw" INTEGER NOT NULL,
    "lost" INTEGER NOT NULL,
    "gf" INTEGER NOT NULL,
    "ga" INTEGER NOT NULL,
    "gd" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "groupRank" INTEGER NOT NULL,

    CONSTRAINT "GroupStanding_pkey" PRIMARY KEY ("teamId")
);

-- CreateTable
CREATE TABLE "StageQualifier" (
    "tier" "PredictionTier" NOT NULL,
    "teamId" INTEGER NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "StageQualifier_pkey" PRIMARY KEY ("tier","teamId")
);

-- CreateTable
CREATE TABLE "TopScorer" (
    "playerId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "teamId" INTEGER,
    "goals" INTEGER NOT NULL,
    "assists" INTEGER,
    "minutes" INTEGER,

    CONSTRAINT "TopScorer_pkey" PRIMARY KEY ("playerId")
);

-- CreateTable
CREATE TABLE "BonusActual" (
    "key" TEXT NOT NULL,
    "teamId" INTEGER,
    "playerId" INTEGER,
    "provisional" BOOLEAN NOT NULL DEFAULT true,
    "decidedAt" TIMESTAMP(3),
    "notes" TEXT,

    CONSTRAINT "BonusActual_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ParticipantScore" (
    "participantId" INTEGER NOT NULL,
    "groupPts" INTEGER NOT NULL,
    "knockoutPts" INTEGER NOT NULL,
    "bonusPts" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "knockoutPotentialPts" INTEGER NOT NULL DEFAULT 0,
    "projectedTotal" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER NOT NULL,
    "prevRank" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ParticipantScore_pkey" PRIMARY KEY ("participantId")
);

-- CreateTable
CREATE TABLE "RankSnapshot" (
    "id" SERIAL NOT NULL,
    "participantId" INTEGER NOT NULL,
    "syncRunId" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "groupPts" INTEGER NOT NULL,
    "knockoutPts" INTEGER NOT NULL,
    "bonusPts" INTEGER NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RankSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" SERIAL NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "engineVersion" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Team_name_key" ON "Team"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Company_name_key" ON "Company"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Participant_slug_key" ON "Participant"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Match_externalId_key" ON "Match"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Match_matchNo_key" ON "Match"("matchNo");

-- CreateIndex
CREATE INDEX "Match_stage_idx" ON "Match"("stage");

-- CreateIndex
CREATE INDEX "Match_status_idx" ON "Match"("status");

-- CreateIndex
CREATE INDEX "GroupPrediction_participantId_idx" ON "GroupPrediction"("participantId");

-- CreateIndex
CREATE INDEX "KnockoutPrediction_participantId_idx" ON "KnockoutPrediction"("participantId");

-- CreateIndex
CREATE INDEX "ParticipantScore_rank_idx" ON "ParticipantScore"("rank");

-- CreateIndex
CREATE INDEX "RankSnapshot_participantId_capturedAt_idx" ON "RankSnapshot"("participantId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RankSnapshot_participantId_syncRunId_key" ON "RankSnapshot"("participantId", "syncRunId");

-- AddForeignKey
ALTER TABLE "Participant" ADD CONSTRAINT "Participant_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupPrediction" ADD CONSTRAINT "GroupPrediction_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupPrediction" ADD CONSTRAINT "GroupPrediction_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnockoutPrediction" ADD CONSTRAINT "KnockoutPrediction_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusPrediction" ADD CONSTRAINT "BonusPrediction_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipantScore" ADD CONSTRAINT "ParticipantScore_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
