// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// Rules: 30 orders (size 1-5, ceiling 8-28), each bot starts each half with 24
// capacity, cost is 3 points per unit, a bid is valid only above cost, at or
// below the ceiling, with enough capacity left. Lowest valid bid wins; seat A
// wins ties (fixed seat priority). The same order sequence is played twice
// with seats swapped; higher total score wins, equal totals draw. An order
// with no valid bid goes to nobody. No Math.random, no Date: same seed and
// same two bots always produce the identical duel log and log hash.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'A'; // seat A wins equal bids, always

/** Hash any seed (number or text) to a uint32. */
export function seedToUint32(seed) {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small deterministic PRNG, returns floats in [0, 1). */
export function seededRng(seed) {
  let a = seedToUint32(seed);
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders for a seed: [{size: 1..5, ceiling: 8..28}]. */
export function generateOrders(seed) {
  const rng = seededRng(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21),
    });
  }
  return orders;
}

/** Why a bid is invalid, or null when it is valid. Pass (null) is always allowed. */
export function bidProblem(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return null;
  if (!Number.isInteger(bid)) return 'not a whole number';
  if (capacityLeft < order.size) return 'not enough capacity left';
  if (bid <= COST_PER_UNIT * order.size) return 'not above cost';
  if (bid > order.ceiling) return 'above the ceiling';
  return null;
}

/**
 * Play one half: botA in seat A (tie priority), botB in seat B.
 * A bot is {id, name, bid(state) -> integer bid | null to pass}.
 * state = {seed, half, seat, orderIndex, ordersLeft, size, ceiling, cost,
 *          capacityLeft, score, history, rng} — only what the brief allows a
 * bot to see: the order, its own capacity/score/history, never the rival bid.
 */
export function playHalf(botA, botB, orders, seed, half) {
  const seats = [
    { seat: 'A', bot: botA, capacity: START_CAPACITY, score: 0, history: [], rng: seededRng(`bot:${seed}:${half}:${botA.id}`) },
    { seat: 'B', bot: botB, capacity: START_CAPACITY, score: 0, history: [], rng: seededRng(`bot:${seed}:${half}:${botB.id}`) },
  ];
  const rows = [];
  for (const order of orders) {
    const cost = COST_PER_UNIT * order.size;
    const bids = seats.map((s) => {
      const state = {
        seed, half, seat: s.seat,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size, ceiling: order.ceiling, cost,
        capacityLeft: s.capacity, score: s.score,
        history: s.history.slice(),
        rng: s.rng,
      };
      let bid = null;
      try { bid = s.bot.bid(state); } catch { bid = null; }
      const problem = bidProblem(bid, order, s.capacity);
      return { seat: s.seat, botId: s.bot.id, bid: bid ?? null, valid: bid != null && problem === null, problem };
    });
    const valid = bids.filter((b) => b.valid);
    let winner = null;
    if (valid.length > 0) {
      const lowest = Math.min(...valid.map((b) => b.bid));
      // Fixed seat priority: on equal lowest bids seat A wins.
      winner = valid.find((b) => b.bid === lowest && b.seat === SEAT_PRIORITY) ?? valid.find((b) => b.bid === lowest);
    }
    let profit = 0;
    if (winner) {
      const s = seats.find((x) => x.seat === winner.seat);
      profit = winner.bid - cost;
      s.capacity -= order.size;
      s.score += profit;
    }
    for (const s of seats) {
      const mine = bids.find((b) => b.seat === s.seat);
      s.history.push({ orderIndex: order.index, bid: mine.bid, won: winner?.seat === s.seat });
    }
    rows.push({
      half, index: order.index, size: order.size, ceiling: order.ceiling, cost,
      bidA: bids[0].bid, bidB: bids[1].bid,
      validA: bids[0].valid, validB: bids[1].valid,
      problemA: bids[0].problem, problemB: bids[1].problem,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null,
      profit,
      capacityA: seats[0].capacity, capacityB: seats[1].capacity,
      scoreA: seats[0].score, scoreB: seats[1].score,
      reason: explainOrder(order, bids, winner, profit),
    });
  }
  return {
    half, seatA: botA.id, seatB: botB.id, rows,
    scoreA: seats[0].score, scoreB: seats[1].score,
    capacityA: seats[0].capacity, capacityB: seats[1].capacity,
  };
}

/** Plain-language reason an order was won, lost, or went to nobody. */
export function explainOrder(order, bids, winner, profit) {
  const cost = COST_PER_UNIT * order.size;
  const show = (b) => (b.bid === null ? 'passed' : b.valid ? `bid ${b.bid}` : `bid ${b.bid} (invalid: ${b.problem})`);
  const line = `Seat A ${show(bids[0])}, seat B ${show(bids[1])} on size ${order.size}, ceiling ${order.ceiling}, cost ${cost}.`;
  if (!winner) return `${line} No valid bid, so the order goes to nobody.`;
  const loser = bids.find((b) => b.seat !== winner.seat);
  let why;
  if (!loser.valid) why = 'the only valid bid wins';
  else if (loser.bid === winner.bid) why = 'equal bids, fixed seat priority gives it to seat A';
  else why = 'the lowest valid bid wins';
  return `${line} Seat ${winner.seat} takes it: ${why}. Profit ${winner.bid} - ${cost} = +${profit}, capacity spent ${order.size}.`;
}

/**
 * A full duel: the seed's 30 orders played twice, seats swapped, each bot
 * restarting with 24 capacity. Returns the complete, hashable duel log.
 */
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const half1 = playHalf(botA, botB, orders, seed, 1);
  const half2 = playHalf(botB, botA, orders, seed, 2);
  const totalA = half1.scoreA + half2.scoreB; // botA sits in B during half 2
  const totalB = half1.scoreB + half2.scoreA;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: botA.id, botB: botB.id,
    botAName: botA.name, botBName: botB.name,
    seatPriority: SEAT_PRIORITY,
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
    orders,
    halves: [half1, half2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    totalA, totalB,
    winnerBotId: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
    result: totalA === totalB ? 'draw' : totalA > totalB ? `${botA.name} wins` : `${botB.name} wins`,
  };
  log.hash = hashDuelLog(log);
  return log;
}

/** Canonical JSON of the log without its hash field, keys in fixed order. */
export function canonicalLogJson(log) {
  const { hash, ...rest } = log;
  return JSON.stringify(rest);
}

/** Short 16-hex-digit hash of the duel log (two FNV-1a passes). */
export function hashDuelLog(log) {
  const text = canonicalLogJson(log);
  const pass = (init) => {
    let h = init;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  return pass(0x811c9dc5) + pass(0x9e3779b9);
}

/** Re-simulate a log from its seed and bots; true when the hash reproduces. */
export function verifyReplay(log, botById) {
  const a = botById(log.botA);
  const b = botById(log.botB);
  if (!a || !b) return { ok: false, reason: 'unknown bot id in log' };
  const fresh = runDuel(a, b, log.seed);
  return {
    ok: fresh.hash === log.hash && canonicalLogJson(fresh) === canonicalLogJson(log),
    expectedHash: log.hash,
    replayedHash: fresh.hash,
    reason: fresh.hash === log.hash ? 're-simulation reproduces the identical log' : 'hash mismatch',
  };
}
