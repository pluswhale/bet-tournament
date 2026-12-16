-- Rebuilds player_scores from bets (D-28). Safe while consumers run:
-- the table lock waits for in-flight transactions and holds new ones until commit.
BEGIN;

LOCK TABLE player_scores IN EXCLUSIVE MODE;

INSERT INTO player_scores (tournament_id, player_id, points, reached_at, updated_at)
SELECT tournament_id,
       player_id,
       COALESCE(SUM(points) FILTER (WHERE status = 'SETTLED'), 0),
       MAX(settled_at) FILTER (WHERE status = 'SETTLED' AND points > 0),
       now()
FROM bets
WHERE player_id IS NOT NULL
GROUP BY tournament_id, player_id
ON CONFLICT (tournament_id, player_id) DO UPDATE
SET points = EXCLUDED.points,
    reached_at = EXCLUDED.reached_at,
    updated_at = now();

COMMIT;
