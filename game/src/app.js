// BotArena screens: Arena (live duel), Replay (step a finished duel from its
// seed), Leaderboard (round-robin), Compare versions, Developer (bot
// interface + duel-log JSON export/import). Every screen is driven by the
// real engine in engine.js — nothing here is hard-coded results.
// Deep links: ?screen=replay&seed=99&a=marge&b=taktik-v1&step=3
import { runDuel, verifyReplay, START_CAPACITY } from './engine.js';
import { BOTS, BOT_VERSIONS, botById, registerParameterBot } from './bots.js';
import { roundRobinLeaderboard, headToHeadPoints, LEADERBOARD_SEEDS } from './leaderboard.js';
import { compareBotVersions, COMPARE_SEEDS } from './compare.js';
import { exportDuelLogJson, importDuelLogJson, downloadDuelLog } from './logio.js';

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('screen') || params.get('shot') || 'arena',
  botAId: params.get('a') || 'marge',
  botBId: params.get('b') || 'taktik-v1',
  seed: params.get('seed') || '99',
  cursor: Math.min(60, Math.max(0, Number(params.get('step') ?? 0))), // orders revealed, 0..60
  playing: false,
  timer: null,
  log: null,
  compareX: 'taktik-v1',
  compareY: 'taktik-v2',
  notice: null,
};
const customBots = [];

const $app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const allBots = () => [...BOTS, ...customBots];
const pickableBots = () => [...BOTS, ...BOT_VERSIONS.filter((v) => !BOTS.some((b) => b.id === v.id)), ...customBots];

function rebuildDuel(keepCursor = false) {
  state.log = runDuel(botById(state.botAId), botById(state.botBId), state.seed);
  if (!keepCursor) state.cursor = 0;
  stopPlaying();
}

/** Flat view of the duel at the cursor: current row, running totals. */
function duelView() {
  const log = state.log;
  const rows = log.halves.flatMap((h) => h.rows);
  const revealed = rows.slice(0, state.cursor);
  const current = revealed[revealed.length - 1] ?? null;
  const half = state.cursor <= 30 ? 1 : 2;
  // Totals so far, credited to botA/botB (seats swap in half 2).
  let totalA = 0, totalB = 0;
  for (const r of revealed) {
    if (r.winnerBotId === log.botA) totalA += r.profit;
    if (r.winnerBotId === log.botB) totalB += r.profit;
  }
  const seatOf = (botId) => (half === 1 ? (botId === log.botA ? 'A' : 'B') : (botId === log.botA ? 'B' : 'A'));
  const capOf = (botId) => {
    if (!current || current.half !== half) return START_CAPACITY;
    return seatOf(botId) === 'A' ? current.capacityA : current.capacityB;
  };
  return { log, rows, revealed, current, half, totalA, totalB, seatOf, capOf, finished: state.cursor >= 60 };
}

function seedStrip(view) {
  const { log } = view;
  return `<div class="seed-strip">
    <span><span class="lbl">SEED</span> <span class="val">${esc(log.seed)}</span></span>
    <span><span class="lbl">LOG HASH</span> <span class="val hash">${log.hash}</span></span>
    <span class="matchup"><span class="a">${esc(log.botAName)}</span> vs <span class="b">${esc(log.botBName)}</span></span>
  </div>`;
}

function botOptions(selectedId, bots = pickableBots()) {
  return bots.map((b) => `<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

function duelControls() {
  return `<div class="controls">
    <label>Bot A<select id="pick-a">${botOptions(state.botAId)}</select></label>
    <label>Bot B<select id="pick-b">${botOptions(state.botBId)}</select></label>
    <label>Seed<input id="pick-seed" value="${esc(state.seed)}" size="10"></label>
    <button id="new-duel" class="primary">New duel</button>
    <button id="random-seed">Random seed</button>
    <div class="spacer"></div>
    <div class="transport">
      <button id="step-start" title="Back to start">⏮</button>
      <button id="step-back" title="Step back one order">◀ Step</button>
      <button id="play-pause" class="primary">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button id="step-fwd" title="Step forward one order">Step ▶</button>
      <button id="step-end" title="Jump to the end">⏭</button>
    </div>
  </div>`;
}

function capacityPips(left) {
  return `<div class="capacity-pips">${Array.from({ length: START_CAPACITY }, (_, i) =>
    `<span class="pip ${i < left ? 'on' : ''}"></span>`).join('')}</div>
    <div class="capacity-num">capacity left <b>${left}</b> / ${START_CAPACITY}</div>`;
}

function bidBox(view, botId) {
  const { current, seatOf } = view;
  if (!current || current.half !== view.half) {
    return `<div class="bid-box"><div class="bid-lbl">SEALED BID</div><div class="bid-val">—</div><div class="bid-note">waiting for the order</div></div>`;
  }
  const seat = seatOf(botId);
  const bid = seat === 'A' ? current.bidA : current.bidB;
  const valid = seat === 'A' ? current.validA : current.validB;
  const problem = seat === 'A' ? current.problemA : current.problemB;
  const won = current.winnerBotId === botId;
  const note = bid === null ? 'passed' : !valid ? `invalid: ${problem}` : won ? `wins the order · profit +${current.profit}` : 'valid, but not the lowest';
  return `<div class="bid-box ${won ? 'won' : ''}"><div class="bid-lbl">SEALED BID · ORDER ${current.index}</div>
    <div class="bid-val">${bid === null ? 'pass' : bid}</div><div class="bid-note">${esc(note)}</div></div>`;
}

function botCard(view, side) {
  const botId = side === 'a' ? view.log.botA : view.log.botB;
  const bot = botById(botId);
  const total = side === 'a' ? view.totalA : view.totalB;
  const isWinner = view.finished && view.log.winnerBotId === botId;
  return `<section class="bot-card ${side} ${isWinner ? 'winner' : ''}">
    <div class="bot-seat">SEAT ${view.seatOf(botId)}${view.seatOf(botId) === 'A' ? ' · WINS TIES' : ''} · HALF ${view.half} OF 2</div>
    <div class="bot-name">${esc(bot.name)}${isWinner ? ' 🏆' : ''}</div>
    <div class="bot-tag">${esc(bot.tagline)}</div>
    <div class="bot-score">${total} <small>points total</small></div>
    ${capacityPips(view.capOf(botId))}
    ${bidBox(view, botId)}
  </section>`;
}

function orderCard(view) {
  const { current, log } = view;
  const next = view.rows[state.cursor] ?? null;
  const shown = current && current.half === view.half ? current : next;
  if (view.finished) {
    return `<section class="order-card"><div class="order-title">DUEL FINISHED</div>
      <div class="order-big">${esc(log.result)}</div>
      <div class="order-facts">
        <div class="fact"><div class="v">${log.totalA}</div><div class="k">${esc(log.botAName)}</div></div>
        <div class="fact"><div class="v">${log.totalA === log.totalB ? '=' : log.totalA > log.totalB ? '>' : '<'}</div><div class="k">TOTAL</div></div>
        <div class="fact"><div class="v">${log.totalB}</div><div class="k">${esc(log.botBName)}</div></div>
      </div>
      <div class="verdict">Both halves played on seed ${esc(log.seed)} — seats swapped, capacity reset to 24. Replay it any time: the log hash must match.</div>
    </section>`;
  }
  const verdict = current && current.half === view.half
    ? current.reason
    : view.cursor === 30
      ? 'Half 1 done. Seats swap, capacity resets to 24, the same 30 orders play again.'
      : 'Press Play or Step: both bots hand in a sealed bid, the lowest valid bid wins.';
  return `<section class="order-card">
    <div class="half-note">HALF ${view.half} OF 2${view.half === 2 ? ' · SEATS SWAPPED' : ''}</div>
    <div class="order-title">DELIVERY ORDER ${shown.index} / 30</div>
    <div class="size-blocks">${Array.from({ length: 5 }, (_, i) => `<span class="${i < shown.size ? '' : 'off'}"></span>`).join('')}</div>
    <div class="order-facts">
      <div class="fact"><div class="v">${shown.size}</div><div class="k">SIZE (UNITS)</div></div>
      <div class="fact"><div class="v">${shown.ceiling}</div><div class="k">CEILING</div></div>
      <div class="fact"><div class="v">${shown.cost}</div><div class="k">COST 3×${shown.size}</div></div>
    </div>
    <div class="verdict">${esc(verdict)}</div>
  </section>`;
}

function orderTrack(view) {
  const cells = view.rows.map((r, i) => {
    let cls = '';
    if (i < state.cursor) cls = r.winnerBotId === view.log.botA ? 'a' : r.winnerBotId === view.log.botB ? 'b' : 'none';
    if (i === state.cursor - 1) cls += ' now';
    return `<span class="cell ${cls}" title="Half ${r.half} order ${r.index}">${r.index}</span>`;
  }).join('');
  return `<div class="track">${cells}</div>
    <div class="track-lbl"><span>Half 1 — ${esc(view.log.botAName)} in seat A</span>
    <span>order ${Math.min(state.cursor, 60)} / 60 revealed</span>
    <span>Half 2 — seats swapped</span></div>`;
}

function scoreChart(view) {
  const pts = { a: [[0, 0]], b: [[0, 0]] };
  let ta = 0, tb = 0;
  view.revealed.forEach((r, i) => {
    if (r.winnerBotId === view.log.botA) ta += r.profit;
    if (r.winnerBotId === view.log.botB) tb += r.profit;
    pts.a.push([i + 1, ta]); pts.b.push([i + 1, tb]);
  });
  const max = Math.max(20, ta, tb);
  const line = (p) => p.map(([x, y]) => `${(x / 60) * 560 + 10},${140 - (y / max) * 125}`).join(' ');
  return `<svg class="chart" viewBox="0 0 580 150" role="img" aria-label="Running score chart">
    <line x1="310" y1="8" x2="310" y2="142" stroke="#2a3648" stroke-dasharray="4 4"/>
    <text x="314" y="20" fill="#93a4bb" font-size="12">half 2 · seats swap</text>
    <polyline points="${line(pts.a)}" fill="none" stroke="#ffb020" stroke-width="3"/>
    <polyline points="${line(pts.b)}" fill="none" stroke="#38bdf8" stroke-width="3"/>
    <text x="12" y="20" fill="#ffb020" font-size="14" font-weight="700">${esc(view.log.botAName)} ${ta}</text>
    <text x="12" y="40" fill="#38bdf8" font-size="14" font-weight="700">${esc(view.log.botBName)} ${tb}</text>
  </svg>`;
}

function orderTable(view, { all = false, limit = 9 } = {}) {
  const rows = all ? view.rows : view.revealed.slice(-limit);
  const nameOf = (id) => (id === view.log.botA ? view.log.botAName : view.log.botBName);
  const body = rows.map((r) => {
    const globalIndex = (r.half - 1) * 30 + r.index;
    const cls = globalIndex === state.cursor ? 'now' : '';
    const winner = r.winnerBotId === null ? '<span class="muted">nobody</span>'
      : `<span class="${r.winnerBotId === view.log.botA ? 'win-a' : 'win-b'}">${esc(nameOf(r.winnerBotId))} +${r.profit}</span>`;
    const bid = (v, valid) => (v === null ? '<span class="muted">pass</span>' : valid ? v : `<span class="neg">${v}✗</span>`);
    return `<tr class="${cls}"><td>H${r.half} #${r.index}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
      <td>${bid(r.bidA, r.validA)}</td><td>${bid(r.bidB, r.validB)}</td><td>${winner}</td>
      <td>${r.capacityA}/${r.capacityB}</td><td>${r.scoreA}–${r.scoreB}</td></tr>`;
  }).join('');
  return `<table><thead><tr><th>Order</th><th>Size</th><th>Ceil</th><th>Cost</th>
    <th>Bid A</th><th>Bid B</th><th>Winner</th><th>Cap A/B</th><th>Score A–B</th></tr></thead>
    <tbody>${body || '<tr><td colspan="9" class="muted">No orders revealed yet.</td></tr>'}</tbody></table>`;
}

function renderArena() {
  const view = duelView();
  $app.innerHTML = `${seedStrip(view)}${duelControls()}
    <div class="versus">${botCard(view, 'a')}${orderCard(view)}${botCard(view, 'b')}</div>
    ${orderTrack(view)}
    <div class="grid2">
      <section class="panel"><h2>Running score</h2>${scoreChart(view)}
        <p class="muted small">Profit per order = winning bid − cost (3 × size). Capacity is spent only by the winner.
        An order with no valid bid — both pass, or the ceiling sits at or below cost — goes to nobody.</p></section>
      <section class="panel"><h2>Latest orders</h2>${orderTable(view)}
        <p class="muted small">Full 60-order log on the Replay screen; export it as JSON from Developer.</p></section>
    </div>`;
  wireDuelControls();
}

function renderReplay() {
  const view = duelView();
  const { current, log } = view;
  const check = verifyReplay(log, botById);
  $app.innerHTML = `${seedStrip(view)}
    <div class="controls">
      <label>Bot A<select id="pick-a">${botOptions(state.botAId)}</select></label>
      <label>Bot B<select id="pick-b">${botOptions(state.botBId)}</select></label>
      <label>Open duel from seed<input id="pick-seed" value="${esc(state.seed)}" size="10"></label>
      <button id="new-duel" class="primary">Open replay</button>
      <div class="spacer"></div>
      <div class="transport">
        <button id="step-start">⏮</button><button id="step-back">◀ Step</button>
        <button id="play-pause" class="primary">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
        <button id="step-fwd">Step ▶</button><button id="step-end">⏭</button>
      </div>
    </div>
    <input type="range" id="replay-slider" min="0" max="60" value="${state.cursor}" aria-label="Replay position">
    <div class="grid2">
      <section class="panel">
        <h2>${current ? `Half ${current.half}, order ${current.index} of 30 — why it went this way` : 'Step into the duel'}</h2>
        <p style="font-size:19px">${current ? esc(current.reason) : 'Move the slider or press Step. Every order explains itself: bids, validity, tie priority, profit and capacity.'}</p>
        <div class="kv">
          <div class="item"><span>FINAL</span><b>${esc(log.result)} ${log.totalA}–${log.totalB}</b></div>
          <div class="item"><span>REPLAY CHECK</span><b>${check.ok ? '✓ hash reproduces' : '✗ mismatch'}</b></div>
          <div class="item"><span>SEAT PRIORITY</span><b>Seat A wins ties</b></div>
        </div>
        <p class="muted">Re-simulated from seed <b>${esc(log.seed)}</b> just now: hash <span style="font-family:var(--mono)">${check.replayedHash}</span>
        ${check.ok ? 'matches the log exactly — this replay is the duel, not a recording of it.' : 'does not match!'}</p>
        <button id="export-log">⬇ Export duel log JSON</button>
        <button id="goto-dev">Import a log…</button>
      </section>
      <section class="panel"><h2>All 60 orders</h2><div class="scroll" id="replay-scroll">${orderTable(view, { all: true })}</div></section>
    </div>`;
  wireDuelControls();
  document.getElementById('replay-slider').addEventListener('input', (e) => { state.cursor = Number(e.target.value); render(); });
  document.getElementById('export-log').addEventListener('click', () => downloadDuelLog(state.log));
  document.getElementById('goto-dev').addEventListener('click', () => switchScreen('developer'));
  const scroller = document.getElementById('replay-scroll');
  const now = scroller?.querySelector('tr.now');
  if (scroller && now) scroller.scrollTop = Math.max(0, now.offsetTop - scroller.clientHeight / 2);
}

let leaderboardCache = null;
function renderLeaderboard() {
  leaderboardCache ??= roundRobinLeaderboard(BOTS, LEADERBOARD_SEEDS);
  const { rows, matches } = leaderboardCache;
  const matrix = headToHeadPoints(BOTS, matches);
  const medals = ['🥇', '🥈', '🥉'];
  $app.innerHTML = `
    <div class="seed-strip"><span><span class="lbl">ROUND-ROBIN</span> <span class="val">6 bots · ${matches.length} duels</span></span>
      <span class="matchup">3 pts win · 1 pt draw</span></div>
    <p class="muted" style="margin-top:0">Every pair meets on seeds ${LEADERBOARD_SEEDS.join(', ')}, in both seat orders
    (each duel itself swaps seats between halves, capacity resetting to 24). Same seeds every load — the table never changes.</p>
    <div class="grid2">
      <section class="panel"><h2>League table</h2>
        <table class="big-table"><thead><tr><th>#</th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg score</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="${r.rank === 1 ? 'champion' : ''}">
          <td class="rank-medal">${medals[r.rank - 1] ?? r.rank}</td><td><b>${esc(r.name)}</b></td>
          <td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.avgScore.toFixed(1)}</td></tr>`).join('')}
        </tbody></table>
        <p class="muted small">Average score is points per duel (both halves). Winning duels and scoring heavily are different skills:
        watch who tops each column.</p></section>
      <section class="panel"><h2>Head-to-head league points</h2>
        <table><thead><tr><th>vs →</th>${BOTS.map((b) => `<th>${esc(b.name.split(' ')[0])}</th>`).join('')}</tr></thead>
        <tbody>${BOTS.map((b) => `<tr><td><b>${esc(b.name)}</b></td>${BOTS.map((c) =>
          `<td>${matrix[b.id][c.id] === null ? '—' : matrix[b.id][c.id]}</td>`).join('')}</tr>`).join('')}
        </tbody></table>
        <h3>The six reference bots</h3>
        ${BOTS.map((b) => `<p style="margin:6px 0"><b>${esc(b.name)}</b> — <span class="muted">${esc(b.tagline)}</span></p>`).join('')}
      </section>
    </div>`;
}

function renderCompare() {
  const opponents = [botById('sprint'), botById('marge'), botById('zufall-fix')];
  const result = compareBotVersions(botById(state.compareX), botById(state.compareY), opponents, COMPARE_SEEDS);
  const flips = result.changedOrders.filter((c) => c.winnerChanged);
  const shown = [...flips, ...result.changedOrders.filter((c) => !c.winnerChanged)].slice(0, 14);
  $app.innerHTML = `
    <div class="seed-strip"><span><span class="lbl">VERSIONS</span>
      <span class="val">${esc(result.versionX.name)} → ${esc(result.versionY.name)}</span></span>
      <span class="matchup ${result.diff >= 0 ? 'pos' : 'neg'}">${result.diff >= 0 ? '+' : ''}${result.diff} points</span></div>
    <div class="controls">
      <label>Version X<select id="cmp-x">${botOptions(state.compareX, BOT_VERSIONS)}</select></label>
      <label>Version Y<select id="cmp-y">${botOptions(state.compareY, BOT_VERSIONS)}</select></label>
      <span class="muted">same 3 opponents (Sprint, Marge, Zufall-fix) · same seeds ${COMPARE_SEEDS.join(', ')} · identical order sequences</span>
    </div>
    <div class="notice ${result.diff >= 0 ? 'ok' : 'err'}">${esc(result.verdict)}
      Duel record: ${result.versionX.name} ${result.winsX}W/${result.drawsX}D · ${result.versionY.name} ${result.winsY}W/${result.drawsY}D
      over ${opponents.length * COMPARE_SEEDS.length} duels each. ${result.changedOrders.length} of ${opponents.length * COMPARE_SEEDS.length * 60} orders changed (${flips.length} changed winner).</div>
    <div class="grid2">
      <section class="panel"><h2>Score by opponent (5 seeds each)</h2>
        <table class="big-table"><thead><tr><th>Opponent</th><th>${esc(result.versionX.name)}</th><th>${esc(result.versionY.name)}</th><th>Diff</th></tr></thead>
        <tbody>${result.perOpponent.map((r) => `<tr><td><b>${esc(r.opponent)}</b></td><td>${r.scoreX}</td><td>${r.scoreY}</td>
          <td class="${r.diff >= 0 ? 'pos' : 'neg'}">${r.diff >= 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
        <tr class="champion"><td><b>Total</b></td><td><b>${result.totalX}</b></td><td><b>${result.totalY}</b></td>
          <td class="${result.diff >= 0 ? 'pos' : 'neg'}"><b>${result.diff >= 0 ? '+' : ''}${result.diff}</b></td></tr></tbody></table>
        <p class="muted small">Because seeds and opponents are identical, every point of difference is caused by the version change alone.</p></section>
      <section class="panel"><h2>Orders where the result changed</h2>
        <table><thead><tr><th>Vs · seed · order</th><th>Size/Ceil</th><th>Bid X→Y</th><th>Winner X → Y</th></tr></thead>
        <tbody>${shown.map((c) => `<tr class="${c.winnerChanged ? 'flip' : ''}">
          <td>${esc(c.opponent)} · s${c.seed} · H${c.half}#${c.order}</td><td>${c.size}/${c.ceiling}</td>
          <td>${c.bidX ?? 'pass'} → ${c.bidY ?? 'pass'}</td><td>${esc(c.winnerX)} → ${esc(c.winnerY)}</td></tr>`).join('')}
        </tbody></table>
        <p class="muted small">Winner flips first (green). Showing ${shown.length} of ${result.changedOrders.length} changed orders.</p></section>
    </div>`;
  document.getElementById('cmp-x').addEventListener('change', (e) => { state.compareX = e.target.value; render(); });
  document.getElementById('cmp-y').addEventListener('change', (e) => { state.compareY = e.target.value; render(); });
}

function renderDeveloper() {
  const view = duelView();
  $app.innerHTML = `
    <div class="seed-strip"><span><span class="lbl">DEVELOPER</span> <span class="val">bot interface + log JSON</span></span>
      <span class="matchup"><span class="a">${esc(view.log.botAName)}</span> vs <span class="b">${esc(view.log.botBName)}</span> · seed ${esc(view.log.seed)}</span></div>
    ${state.notice ? `<div class="notice ${state.notice.ok ? 'ok' : 'err'}">${esc(state.notice.text)}</div>` : ''}
    <div class="grid2">
      <section class="panel"><h2>Write a bot</h2>
        <p class="muted" style="margin-top:0">A bot is a JavaScript object with a <code>bid(state)</code> function.
        It sees the order and its own state — never the rival's bid — and returns one whole-number bid, or <code>null</code> to pass.</p>
        <pre class="code">export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  tagline: 'What it does, in one line.',
  bid(state) {
    // state: { seed, half, seat, orderIndex, ordersLeft,
    //          size, ceiling, cost, capacityLeft, score,
    //          history: [{orderIndex, bid, won}],
    //          rng: () =&gt; float in [0,1), seeded }
    if (state.capacityLeft &lt; state.size) return null;
    const margin = state.ordersLeft &lt; 5 ? 1 : 2;
    const bid = state.cost + state.size * margin;
    return bid &lt;= state.ceiling ? bid : null; // pass
  },
};</pre>
        <p class="muted small">A bid counts only above cost (3 × size), at or below the ceiling, with capacity to spare.
        Lowest valid bid wins; seat A wins ties. Use <code>state.rng()</code>, never <code>Math.random()</code>, or replays diverge.
        Add the object to <code>BOTS</code> in <code>game/src/bots.js</code> and it appears on every screen.</p>
        <h3>Try a parameter bot right now</h3>
        <div class="controls">
          <label>Name<input id="custom-name" value="My Bot" size="12"></label>
          <label>Margin / unit<input id="custom-margin" type="number" step="0.1" value="1.4" size="6"></label>
          <label>Pass below headroom/unit<input id="custom-pass" type="number" step="0.1" value="0.5" size="6"></label>
          <button id="register-bot" class="primary">Register bot</button>
        </div>
        <p class="muted small">Registered bots join the Arena/Replay pickers immediately, for this session.</p>
      </section>
      <section class="panel"><h2>Duel log JSON — export / import</h2>
        <p class="muted" style="margin-top:0">The full log of the current duel (seed ${esc(view.log.seed)}, hash
        <span style="font-family:var(--mono)">${view.log.hash}</span>): orders, both halves, every bid, winner, reason, totals.</p>
        <div class="controls">
          <button id="export-log" class="primary">⬇ Download log JSON</button>
          <button id="copy-log">Copy to clipboard</button>
        </div>
        <textarea class="log" id="import-text" placeholder="Paste a duel log JSON here to import it. Import re-simulates the duel from its seed and refuses the file unless the hash reproduces exactly."></textarea>
        <div class="controls" style="margin-top:10px">
          <button id="import-log" class="primary">Import + verify replay</button>
          <label>…or from file<input id="import-file" type="file" accept="application/json"></label>
        </div>
        <details><summary class="muted">Preview current log JSON</summary>
        <pre class="code" style="max-height:260px">${esc(exportDuelLogJson(view.log).slice(0, 4000))}…</pre></details>
      </section>
    </div>`;
  document.getElementById('export-log').addEventListener('click', () => downloadDuelLog(state.log));
  document.getElementById('copy-log').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(exportDuelLogJson(state.log)); state.notice = { ok: true, text: 'Duel log JSON copied to clipboard.' }; }
    catch { state.notice = { ok: false, text: 'Clipboard unavailable — use Download instead.' }; }
    render();
  });
  const doImport = (text) => {
    const result = importDuelLogJson(text, botById);
    if (result.ok) {
      state.botAId = result.log.botA; state.botBId = result.log.botB; state.seed = result.log.seed;
      state.log = result.log; state.cursor = 60;
      state.notice = { ok: true, text: `Imported ${result.log.botAName} vs ${result.log.botBName}, seed ${result.log.seed}: replay re-simulation reproduces hash ${result.log.hash}. Open the Replay screen to step through it.` };
    } else {
      state.notice = { ok: false, text: `Import refused: ${result.error}` };
    }
    render();
  };
  document.getElementById('import-log').addEventListener('click', () => doImport(document.getElementById('import-text').value));
  document.getElementById('import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) doImport(await file.text());
  });
  document.getElementById('register-bot').addEventListener('click', () => {
    const bot = registerParameterBot({
      name: document.getElementById('custom-name').value.trim() || 'My Bot',
      marginPerUnit: Number(document.getElementById('custom-margin').value) || 1,
      passBelowHeadroom: Number(document.getElementById('custom-pass').value) || 0,
    });
    if (!customBots.some((b) => b.id === bot.id)) customBots.push(bot);
    state.botBId = bot.id;
    rebuildDuel();
    state.notice = { ok: true, text: `Registered “${bot.name}” and seated it as Bot B. Head to the Arena to watch it duel.` };
    render();
  });
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

function wireDuelControls() {
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('new-duel', () => {
    state.botAId = document.getElementById('pick-a').value;
    state.botBId = document.getElementById('pick-b').value;
    state.seed = document.getElementById('pick-seed').value.trim() || '99';
    rebuildDuel();
    if (state.screen === 'replay') state.cursor = 0;
    render();
  });
  on('random-seed', () => {
    state.seed = String(Math.floor(Math.random() * 900000) + 1000);
    rebuildDuel(); render();
  });
  on('step-start', () => { stopPlaying(); state.cursor = 0; render(); });
  on('step-back', () => { stopPlaying(); state.cursor = Math.max(0, state.cursor - 1); render(); });
  on('step-fwd', () => { stopPlaying(); state.cursor = Math.min(60, state.cursor + 1); render(); });
  on('step-end', () => { stopPlaying(); state.cursor = 60; render(); });
  on('play-pause', () => {
    if (state.playing) { stopPlaying(); render(); return; }
    if (state.cursor >= 60) state.cursor = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.cursor = Math.min(60, state.cursor + 1);
      if (state.cursor >= 60) stopPlaying();
      render();
    }, 650);
    render();
  });
}

function switchScreen(screen) {
  stopPlaying();
  state.screen = screen;
  render();
}

function render() {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.screen === state.screen));
  ({ arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, compare: renderCompare, developer: renderDeveloper }[state.screen] ?? renderArena)();
}

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchScreen(t.dataset.screen)));
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  if (e.key === 'ArrowRight') { stopPlaying(); state.cursor = Math.min(60, state.cursor + 1); render(); }
  if (e.key === 'ArrowLeft') { stopPlaying(); state.cursor = Math.max(0, state.cursor - 1); render(); }
});

rebuildDuel(true);
render();
