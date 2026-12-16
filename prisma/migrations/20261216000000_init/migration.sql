-- CreateEnum
CREATE TYPE "BetStatus" AS ENUM ('SETTLED', 'ROLLED_BACK');

-- CreateTable
CREATE TABLE "bets" (
    "tournament_id" TEXT NOT NULL,
    "bet_id" TEXT NOT NULL,
    "player_id" TEXT,
    "status" "BetStatus" NOT NULL,
    "currency" TEXT,
    "stake" DECIMAL(38,8),
    "win_amount" DECIMAL(38,8),
    "rate_to_usd" DECIMAL(38,8),
    "win_usd" DECIMAL(38,8),
    "points" BIGINT NOT NULL DEFAULT 0,
    "excluded_reason" TEXT,
    "settled_at" TIMESTAMPTZ(3),
    "rolled_back_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bets_pkey" PRIMARY KEY ("tournament_id","bet_id")
);

-- CreateTable
CREATE TABLE "player_scores" (
    "tournament_id" TEXT NOT NULL,
    "player_id" TEXT NOT NULL,
    "points" BIGINT NOT NULL DEFAULT 0,
    "reached_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_scores_pkey" PRIMARY KEY ("tournament_id","player_id")
);

-- CreateIndex
CREATE INDEX "bets_tournament_id_player_id_idx" ON "bets"("tournament_id", "player_id");

-- CreateIndex
CREATE INDEX "player_scores_ranking_idx" ON "player_scores"("tournament_id", "points" DESC, "reached_at", "player_id");


-- Invariants the application relies on.
ALTER TABLE "bets"
  ADD CONSTRAINT "bets_amounts_non_negative" CHECK (
    ("stake" IS NULL OR "stake" >= 0) AND
    ("win_amount" IS NULL OR "win_amount" >= 0) AND
    ("win_usd" IS NULL OR "win_usd" >= 0) AND
    "points" >= 0
  ),
  ADD CONSTRAINT "bets_settled_has_player" CHECK ("status" <> 'SETTLED' OR "player_id" IS NOT NULL);

ALTER TABLE "player_scores"
  ADD CONSTRAINT "player_scores_points_non_negative" CHECK ("points" >= 0),
  ADD CONSTRAINT "player_scores_reached_at_when_scored" CHECK ("points" = 0 OR "reached_at" IS NOT NULL);
