// BotArena engine tests: determinism, replay identity, and the duel rules.
// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDuel, generateOrders, verifyReplay, hashDuelLog, bidProblem } from '../game/src/engine.js';
import { BOTS, BOT_VERSIONS, botById } from '../game/src/bots.js';
import { roundRobinLeaderboard } from '../game/src/leaderboard.js';
import { compareBotVersions } from '../game/src/compare.js';
import { exportDuelLogJson, importDuelLogJson } from '../game/src/logio.js';

test('orders: 30 per duel, size 1-5, ceiling 8-28', () => {
  for (const seed of [1, 99, 'abc', 20261223]) {
    const orders = generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
    }
  }
});

test('determinism: same seed + same bots = identical log and hash', () => {
  const a = runDuel(botById('marge'), botById('taktik-v1'), 99);
  const b = runDuel(botById('marge'), botById('taktik-v1'), 99);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.hash, b.hash);
  const c = runDuel(botById('marge'), botById('taktik-v1'), 100);
  assert.notEqual(a.hash, c.hash);
});

test('replay: re-simulation from the seed reproduces the log', () => {
  for (const bot of BOTS) {
    const log = runDuel(bot, botById('zufall-fix'), 4242);
    const check = verifyReplay(log, botById);
    assert.ok(check.ok, `${bot.id}: ${check.reason}`);
    assert.equal(check.replayedHash, log.hash);
  }
});

test('rules: validity, capacity, profit, seat-A tie priority', () => {
  assert.equal(bidProblem(null, { size: 5, ceiling: 8 }, 24), null); // pass always allowed
  assert.match(bidProblem(15, { size: 5, ceiling: 28 }, 24), /not above cost/);
  assert.match(bidProblem(29, { size: 1, ceiling: 28 }, 24), /above the ceiling/);
  assert.match(bidProblem(20, { size: 5, ceiling: 28 }, 4), /capacity/);
  assert.equal(bidProblem(16, { size: 5, ceiling: 28 }, 24), null);

  const always = (bid) => ({ id: `always-${bid}`, name: `Always ${bid}`, tagline: '', bid: () => bid });
  const tie = runDuel(always(10), always(10), 5);
  for (const half of tie.halves) {
    for (const row of half.rows) {
      if (row.validA && row.validB) assert.equal(row.winnerSeat, 'A', 'seat A wins equal bids');
    }
  }
  const log = runDuel(botById('sprint'), botById('vault'), 7);
  for (const half of log.halves) {
    let capA = 24, capB = 24, scoreA = 0, scoreB = 0;
    for (const row of half.rows) {
      assert.equal(row.cost, 3 * row.size);
      if (row.winnerSeat === 'A') { capA -= row.size; scoreA += row.bidA - row.cost; assert.equal(row.profit, row.bidA - row.cost); }
      if (row.winnerSeat === 'B') { capB -= row.size; scoreB += row.bidB - row.cost; }
      assert.equal(row.capacityA, capA);
      assert.equal(row.capacityB, capB);
      assert.equal(row.scoreA, scoreA);
      assert.equal(row.scoreB, scoreB);
      assert.ok(capA >= 0 && capB >= 0);
      if (row.validA && row.validB && row.bidA !== row.bidB) {
        assert.equal(row.winnerSeat, row.bidA < row.bidB ? 'A' : 'B', 'lowest valid bid wins');
      }
    }
  }
});

test('seats swap: half 2 mirrors half 1 seating, capacity resets to 24', () => {
  const log = runDuel(botById('marge'), botById('mirror'), 99);
  assert.equal(log.halves[0].seatA, 'marge');
  assert.equal(log.halves[1].seatA, 'mirror');
  assert.equal(log.halves[1].seatB, 'marge');
  assert.deepEqual(log.orders, generateOrders(99));
  assert.equal(log.totalA, log.halves[0].scoreA + log.halves[1].scoreB);
  assert.equal(log.totalB, log.halves[0].scoreB + log.halves[1].scoreA);
});

test('an order with no valid bid goes to nobody', () => {
  const passer = { id: 'passer', name: 'Passer', tagline: '', bid: () => null };
  const log = runDuel(passer, passer, 3);
  assert.equal(log.totalA, 0);
  assert.equal(log.winnerBotId, null);
  assert.equal(log.result, 'draw');
  assert.ok(log.halves[0].rows.every((r) => r.winnerSeat === null));
});

test('leaderboard: every pair, both seat orders, points add up', () => {
  const { rows, matches } = roundRobinLeaderboard(BOTS, [11, 23]);
  assert.equal(rows.length, 6);
  assert.equal(matches.length, 15 * 2 * 2);
  for (const r of rows) assert.equal(r.wins + r.draws + r.losses, r.played);
  const totalPoints = rows.reduce((s, r) => s + r.points, 0);
  const decisive = matches.filter((m) => m.winnerBotId !== null).length;
  assert.equal(totalPoints, decisive * 3 + (matches.length - decisive) * 2);
});

test('version comparison: identical tasks, changed orders listed', () => {
  const result = compareBotVersions(BOT_VERSIONS[0], BOT_VERSIONS[1],
    [botById('sprint'), botById('marge'), botById('zufall-fix')], [7, 19]);
  assert.equal(result.diff, result.totalY - result.totalX);
  assert.equal(result.perOpponent.length, 3);
  assert.ok(result.changedOrders.length > 0);
  for (const c of result.changedOrders) assert.ok(c.bidX !== c.bidY || c.winnerX !== c.winnerY);
  const same = compareBotVersions(BOT_VERSIONS[0], BOT_VERSIONS[0], [botById('sprint')], [7]);
  assert.equal(same.diff, 0);
  assert.equal(same.changedOrders.length, 0);
});

test('log export/import round-trips and tampering is refused', () => {
  const log = runDuel(botById('vault'), botById('taktik-v2'), 12345);
  const text = exportDuelLogJson(log);
  const imported = importDuelLogJson(text, botById);
  assert.ok(imported.ok);
  assert.equal(imported.log.hash, log.hash);
  const tampered = JSON.parse(text);
  tampered.totalA += 1;
  assert.equal(importDuelLogJson(JSON.stringify(tampered), botById).ok, false);
  assert.equal(importDuelLogJson('not json', botById).ok, false);
  assert.equal(hashDuelLog(log), log.hash);
});
