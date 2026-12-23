// Version comparison: bot version X and version Y against the same three
// opponents on the same seeds, with every order whose result changed listed.
import { runDuel } from './engine.js';

export const COMPARE_SEEDS = [7, 19, 29, 43, 59];

/**
 * Run X and Y against each opponent on each seed (identical order sequences,
 * identical seats: the version under test is listed first both times).
 * Returns per-opponent totals, the overall difference, and changedOrders:
 * every (opponent, seed, half, order) where the winner or the version's bid
 * differed between the X run and the Y run.
 */
export function compareBotVersions(versionX, versionY, opponents, seeds = COMPARE_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let drawsX = 0;
  let drawsY = 0;
  for (const opponent of opponents) {
    let oppX = 0;
    let oppY = 0;
    let oppAgainstX = 0;
    let oppAgainstY = 0;
    for (const seed of seeds) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      oppX += logX.totalA; oppAgainstX += logX.totalB;
      oppY += logY.totalA; oppAgainstY += logY.totalB;
      if (logX.winnerBotId === versionX.id) winsX++; else if (logX.winnerBotId === null) drawsX++;
      if (logY.winnerBotId === versionY.id) winsY++; else if (logY.winnerBotId === null) drawsY++;
      for (let h = 0; h < 2; h++) {
        for (let i = 0; i < 30; i++) {
          const rx = logX.halves[h].rows[i];
          const ry = logY.halves[h].rows[i];
          // The version under test sits in seat A in half 1, seat B in half 2.
          const bidX = h === 0 ? rx.bidA : rx.bidB;
          const bidY = h === 0 ? ry.bidA : ry.bidB;
          const wonX = rx.winnerBotId === versionX.id;
          const wonY = ry.winnerBotId === versionY.id;
          // Winner category, not bot id: v1 winning vs v2 winning is the
          // same side winning, not a changed result.
          const catX = rx.winnerBotId === null ? 'nobody' : wonX ? 'version' : 'opponent';
          const catY = ry.winnerBotId === null ? 'nobody' : wonY ? 'version' : 'opponent';
          if (bidX !== bidY || catX !== catY) {
            changedOrders.push({
              opponent: opponent.name, seed, half: h + 1, order: i + 1,
              size: rx.size, ceiling: rx.ceiling,
              bidX, bidY,
              winnerX: catX === 'nobody' ? 'nobody' : catX === 'version' ? versionX.name : opponent.name,
              winnerY: catY === 'nobody' ? 'nobody' : catY === 'version' ? versionY.name : opponent.name,
              winnerChanged: catX !== catY,
              profitX: wonX ? rx.profit : 0,
              profitY: wonY ? ry.profit : 0,
            });
          }
        }
      }
    }
    totalX += oppX; totalY += oppY;
    perOpponent.push({
      opponent: opponent.name, opponentId: opponent.id,
      scoreX: oppX, scoreY: oppY, diff: oppY - oppX,
      againstX: oppAgainstX, againstY: oppAgainstY,
      duels: seeds.length,
    });
  }
  return {
    versionX: { id: versionX.id, name: versionX.name },
    versionY: { id: versionY.id, name: versionY.name },
    seeds, perOpponent, changedOrders,
    totalX, totalY, diff: totalY - totalX,
    winsX, winsY, drawsX, drawsY,
    verdict: totalY === totalX
      ? `${versionY.name} scores exactly the same as ${versionX.name} on identical tasks.`
      : totalY > totalX
        ? `${versionY.name} outscores ${versionX.name} by ${totalY - totalX} on identical tasks.`
        : `${versionY.name} scores ${totalX - totalY} less than ${versionX.name} on identical tasks — the change hurt.`,
  };
}
