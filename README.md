# botarena-duel-arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zichen1003/botarena-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zichen1003/botarena-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** is a complete, offline browser app where two autonomous bot
strategies duel over sealed-bid delivery orders. Watch a duel live, replay a
loss order by order with an explanation for every result, run a round-robin
league of the built-in bots, and compare two versions of your own bot on
identical tasks to see exactly which orders your change flipped.

## The duel

- 30 delivery orders, each needing 1–5 capacity units with a price ceiling of
  8–28 points. Each bot starts each half with 24 capacity units.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, and hand in one hidden whole-number bid — or pass.
- A bid is valid only above the bot's cost (3 points per unit), at or below
  the ceiling, with enough capacity left. An order with no valid bid goes to
  nobody.
- The lowest valid bid wins; on equal bids the fixed seat priority decides —
  **seat A wins ties**, shown on every screen.
- The winner spends the capacity and earns its bid minus its cost.
- The same order sequence is played twice with the seats swapped (capacity
  resets to 24). Higher total score wins; equal totals draw.

The same seed and the same two bots always produce exactly the same duel log.
The seed and a short hash of the log are shown large on the Arena and Replay
screens, and importing a log re-simulates the duel from its seed and refuses
the file unless the hash reproduces exactly.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play, pause, step forward/back
   order by order with both sealed bids, the winner, capacity pips, running
   score chart and the full order track visible.
2. **Replay** — open any finished duel from its seed, scrub all 60 orders,
   and read why each order was won, lost, tied or went to nobody.
3. **Leaderboard** — round-robin of all six built-in bots (each pair, both
   seat orders, 8 fixed seeds): wins, draws, losses, league points
   (3 per win, 1 per draw), average score, plus a head-to-head matrix.
4. **Compare versions** — version X vs version Y against the same three
   opponents on the same seeds, with the score difference and every order
   whose result changed (winner flips first).
5. **Developer** — the bot interface, a parameter-bot builder you can seat
   immediately, and JSON export/import of a full duel log.

Built-in bots: **Sprint** (bids low, wins volume), **Marge** (bids for
margin), **Taktik v1** (adapts to remaining capacity and orders left),
**Zufall-fix** (seeded pseudo-random), **Vault** (hoards capacity for rich
ceilings) and **Mirror** (shades bids by its own win rate). All deterministic.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
node --test            # engine tests: determinism, replay, rules
```

No build step and no network: `game/` is plain HTML/CSS/ES modules, served by
any static HTTP server. `main.ts` (Node 22) is the make.fun entry program —
it copies `game/` and `screenshots/` to `/output` and writes `dossier.json`
with the vendored make.fun library in `vendor/makefun-game.ts`.

Deep links work too, e.g. `?screen=replay&seed=99&a=marge&b=taktik-v1&step=3`.

## The bot interface

A bot is a JavaScript object with a `bid(state)` function returning one
whole-number bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  tagline: 'What it does, in one line.',
  bid(state) {
    // state: { seed, half, seat, orderIndex, ordersLeft,
    //          size, ceiling, cost, capacityLeft, score,
    //          history: [{ orderIndex, bid, won }],
    //          rng: () => float in [0,1), seeded per duel }
    if (state.capacityLeft < state.size) return null;
    const margin = state.ordersLeft < 5 ? 1 : 2;
    const bid = state.cost + state.size * margin;
    return bid <= state.ceiling ? bid : null;
  },
};
```

A bot sees the order and its own capacity, score and history — never the
rival's bid. Use `state.rng()` for randomness, never `Math.random()`, or
replays diverge. To add a bot permanently, add the object to `BOTS` in
`game/src/bots.js`; it then appears in every picker and the leaderboard.
Version variants for the comparison screen live in `BOT_VERSIONS` in the
same file.

## Layout

- `game/index.html`, `game/style.css` — the app shell and theme
- `game/src/engine.js` — deterministic duel engine, log hash, replay verify
- `game/src/bots.js` — bot interface, six reference bots, version variants
- `game/src/leaderboard.js` — round-robin league + head-to-head matrix
- `game/src/compare.js` — version comparison with changed-order diff
- `game/src/logio.js` — duel-log JSON export/import with hash verification
- `game/src/app.js` — the five screens
- `test/engine.test.mjs` — `node --test` suite (9 tests)
- `main.ts`, `serve.ts`, `screenshots/`, `shots.json` — entry program,
  local server, and the screenshots it hands in

MIT licensed. No external libraries; the only vendored file is make.fun's
own `vendor/makefun-game.ts`, used unchanged to write the dossier.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
