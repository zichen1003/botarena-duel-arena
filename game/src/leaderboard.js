// Round-robin leaderboard: every pair of built-in bots, both seat orders,
// over a fixed set of seeds. 3 league points per win, 1 per draw.
import { runDuel } from './engine.js';

/** Fixed seed set so the table is identical on every load. */
export const LEADERBOARD_SEEDS = [11, 23, 37, 41, 53, 67, 71, 83];

/**
 * Play the full round-robin. Each pair meets on every seed twice: once with
 * X listed first (X's bot takes seat A in half 1) and once with Y first, so
 * the fixed seat-A tie priority is shared evenly. A duel itself already
 * swaps seats between its two halves.
 * Returns { rows, matches } — rows sorted by points, then average score.
 */
export function roundRobinLeaderboard(bots, seeds = LEADERBOARD_SEEDS) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, tagline: b.tagline,
    played: 0, wins: 0, draws: 0, losses: 0, points: 0,
    scoreFor: 0, scoreAgainst: 0,
  }]));
  const matches = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
          const log = runDuel(first, second, seed);
          matches.push({
            seed, first: first.id, second: second.id,
            totalFirst: log.totalA, totalSecond: log.totalB,
            winnerBotId: log.winnerBotId, hash: log.hash,
          });
          const rowF = table.get(first.id);
          const rowS = table.get(second.id);
          rowF.played++; rowS.played++;
          rowF.scoreFor += log.totalA; rowF.scoreAgainst += log.totalB;
          rowS.scoreFor += log.totalB; rowS.scoreAgainst += log.totalA;
          if (log.winnerBotId === null) {
            rowF.draws++; rowS.draws++; rowF.points += 1; rowS.points += 1;
          } else if (log.winnerBotId === first.id) {
            rowF.wins++; rowS.losses++; rowF.points += 3;
          } else {
            rowS.wins++; rowF.losses++; rowS.points += 3;
          }
        }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r,
    avgScore: r.played ? r.scoreFor / r.played : 0,
    avgAgainst: r.played ? r.scoreAgainst / r.played : 0,
  })).sort((a, b) => b.points - a.points || b.avgScore - a.avgScore || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return { rows, matches, seeds };
}

/** Head-to-head league points matrix: matrix[x][y] = points x took off y. */
export function headToHeadPoints(bots, matches) {
  const matrix = {};
  for (const b of bots) { matrix[b.id] = {}; for (const c of bots) matrix[b.id][c.id] = null; }
  for (const m of matches) {
    const award = (id, pts) => { matrix[id][id === m.first ? m.second : m.first] = (matrix[id][id === m.first ? m.second : m.first] ?? 0) + pts; };
    if (m.winnerBotId === null) { award(m.first, 1); award(m.second, 1); }
    else award(m.winnerBotId, 3);
    const loser = m.winnerBotId === m.first ? m.second : m.first;
    if (m.winnerBotId !== null && matrix[loser][m.winnerBotId] === null) matrix[loser][m.winnerBotId] = 0;
  }
  return matrix;
}
