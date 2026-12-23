// The bot interface and the built-in reference bots.
//
// A bot is a plain object: { id, name, tagline, bid(state) }.
// bid(state) returns one hidden whole-number bid, or null to pass.
// state = {
//   seed, half (1|2), seat ('A'|'B'), orderIndex (1..30), ordersLeft,
//   size (1..5), ceiling (8..28), cost (= 3 * size),
//   capacityLeft, score,           // your own, never the rival's
//   history: [{orderIndex, bid, won}],  // your own past bids this half
//   rng: () => float in [0,1),     // seeded per duel+bot: deterministic
// }
// A bid counts only if it is above cost, at or below the ceiling, and you
// have capacity for the order; anything else is treated as no valid bid.
// To add a bot: write one object like the ones below and push it to BOTS
// (or register a parameter bot on the Developer screen at runtime).

const clampBid = (state, wanted) => {
  if (state.capacityLeft < state.size) return null;
  const bid = Math.min(state.ceiling, Math.max(state.cost + 1, Math.round(wanted)));
  return bid > state.cost && bid <= state.ceiling ? bid : null;
};

/** Sprint: bids barely above cost to win volume, spends capacity fast. */
export function makeSprintBot(marginPerUnit = 0.4) {
  return {
    id: marginPerUnit === 0.4 ? 'sprint' : `sprint-${marginPerUnit}`,
    name: 'Sprint',
    tagline: 'Bids a hair above cost, wins volume, burns capacity early.',
    bid(state) {
      return clampBid(state, state.cost + 1 + state.size * marginPerUnit);
    },
  };
}

/** Marge: bids for margin, only takes orders that pay well per unit. */
export function makeMargeBot(targetMarginPerUnit = 2.2) {
  return {
    id: targetMarginPerUnit === 2.2 ? 'marge' : `marge-${targetMarginPerUnit}`,
    name: 'Marge',
    tagline: 'Holds out for fat margins; passes thin orders without regret.',
    bid(state) {
      const wanted = state.cost + state.size * targetMarginPerUnit;
      if (wanted > state.ceiling) return null; // ceiling too low for her margin
      return clampBid(state, wanted);
    },
  };
}

/**
 * Taktik: adapts to remaining capacity and orders left. Capacity is precious
 * early (bid high), worthless at the end (bid low to spend it), and a scarce
 * capacity reserve is rationed to the best-paying orders.
 */
export function makeTaktikBot(params = {}) {
  const { base = 1.6, urgency = 1.4, version = 'v1' } = params;
  return {
    id: `taktik-${version}`,
    name: `Taktik ${version}`,
    tagline: 'Prices capacity against the clock: dear early, cheap late.',
    bid(state) {
      const ordersLeft = state.ordersLeft + 1;
      const capacityPerOrder = state.capacityLeft / ordersLeft;
      // Scarcity: little capacity per remaining order -> charge more.
      const scarcity = Math.max(0, 1.6 - capacityPerOrder);
      // Endgame: capacity left after order 30 is worth nothing.
      const endgame = state.ordersLeft <= 4 ? (4 - state.ordersLeft) * 0.35 : 0;
      const marginPerUnit = Math.max(0.25, base + scarcity * urgency - endgame);
      // Skip poor orders while capacity is scarce and time remains.
      const headroom = state.ceiling - state.cost;
      if (capacityPerOrder < 0.8 && state.ordersLeft > 6 && headroom < state.size * 1.2) return null;
      return clampBid(state, state.cost + state.size * marginPerUnit);
    },
  };
}

/** Zufall-fix: seeded pseudo-random bids, reproducible from the duel seed. */
export function makeZufallFixBot() {
  return {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Seeded pseudo-random: wild bids, identical on every replay.',
    bid(state) {
      if (state.capacityLeft < state.size) return null;
      if (state.rng() < 0.15) return null;
      const span = state.ceiling - state.cost;
      if (span < 1) return null;
      return state.cost + 1 + Math.floor(state.rng() * span);
    },
  };
}

/** Vault: hoards capacity for the fattest ceilings, strikes late. */
export function makeVaultBot() {
  return {
    id: 'vault',
    name: 'Vault',
    tagline: 'Hoards all 24 capacity for rich ceilings, then spends in a rush.',
    bid(state) {
      const richness = (state.ceiling - state.cost) / state.size; // headroom per unit
      const late = state.ordersLeft <= 8;
      if (!late && richness < 2.6) return null;
      const margin = late ? 0.8 : 1.8;
      return clampBid(state, state.cost + state.size * margin);
    },
  };
}

/** Mirror: learns from its own losses, undercuts its last losing bid. */
export function makeMirrorBot() {
  return {
    id: 'mirror',
    name: 'Mirror',
    tagline: 'Tracks its own win rate and shades bids down after losses.',
    bid(state) {
      const past = state.history.filter((h) => h.bid !== null);
      const winRate = past.length ? past.filter((h) => h.won).length / past.length : 0.5;
      // Losing often -> bid keener; winning easily -> leave more margin.
      const marginPerUnit = 0.6 + winRate * 1.8;
      return clampBid(state, state.cost + state.size * marginPerUnit);
    },
  };
}

/** The six built-in reference bots that ship with the arena. */
export const BOTS = [
  makeSprintBot(),
  makeMargeBot(),
  makeTaktikBot(),
  makeZufallFixBot(),
  makeVaultBot(),
  makeMirrorBot(),
];

/**
 * Named versions for the comparison screen: same family, tuned parameters.
 * Compare X vs Y against identical opponents on identical seeds to see
 * whether a tuning change actually helped, order by order.
 */
export const BOT_VERSIONS = [
  { ...makeTaktikBot({ base: 1.6, urgency: 1.4, version: 'v1' }), name: 'Taktik v1' },
  { ...makeTaktikBot({ base: 1.15, urgency: 2.1, version: 'v2' }), name: 'Taktik v2' },
  { ...makeSprintBot(0.4), id: 'sprint-v1', name: 'Sprint v1' },
  { ...makeSprintBot(0.9), id: 'sprint-v2', name: 'Sprint v2' },
  { ...makeMargeBot(2.2), id: 'marge-v1', name: 'Marge v1' },
  { ...makeMargeBot(1.7), id: 'marge-v2', name: 'Marge v2' },
];

const registry = new Map();
for (const bot of [...BOTS, ...BOT_VERSIONS]) registry.set(bot.id, bot);

/** Look a bot up by id (built-ins, versions, and runtime-registered bots). */
export function botById(id) {
  return registry.get(id) ?? null;
}

/** Register a developer's parameter bot so every screen can pick it. */
export function registerParameterBot({ name, marginPerUnit, passBelowHeadroom }) {
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const bot = {
    id,
    name,
    tagline: `Parameter bot: margin ${marginPerUnit}/unit, passes under ${passBelowHeadroom} headroom/unit.`,
    bid(state) {
      if ((state.ceiling - state.cost) / state.size < passBelowHeadroom) return null;
      return clampBid(state, state.cost + state.size * marginPerUnit);
    },
  };
  registry.set(id, bot);
  return bot;
}
