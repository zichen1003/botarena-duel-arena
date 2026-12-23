// Duel-log JSON export and import: a finished duel travels as one JSON
// document, and importing re-simulates it from its seed to prove the hash.
import { hashDuelLog, verifyReplay } from './engine.js';

/** Serialize a duel log to pretty JSON for export (download or clipboard). */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/**
 * Parse and validate an imported duel log. Returns {ok, log, error, check}
 * where check is the replay verification: the duel is re-simulated from
 * seed + bot ids and must reproduce the identical log hash.
 */
export function importDuelLogJson(text, botById) {
  let log;
  try {
    log = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Not valid JSON: ${err.message}` };
  }
  const problems = validateDuelLogShape(log);
  if (problems.length) return { ok: false, error: problems.join('; ') };
  if (hashDuelLog(log) !== log.hash) {
    return { ok: false, error: 'Log hash does not match its contents — the file was edited or corrupted.' };
  }
  const check = verifyReplay(log, botById);
  if (!check.ok) return { ok: false, error: `Replay check failed: ${check.reason}.` };
  return { ok: true, log, check };
}

/** Structural checks on an imported log before trusting it. */
export function validateDuelLogShape(log) {
  const problems = [];
  if (!log || typeof log !== 'object') return ['log is not an object'];
  if (log.format !== 'botarena-duel-log/v1') problems.push('format is not botarena-duel-log/v1');
  if (typeof log.seed !== 'string') problems.push('seed missing');
  if (!log.botA || !log.botB) problems.push('botA/botB missing');
  if (!Array.isArray(log.orders) || log.orders.length !== 30) problems.push('orders must be 30');
  if (!Array.isArray(log.halves) || log.halves.length !== 2) problems.push('halves must be 2');
  else for (const half of log.halves) {
    if (!Array.isArray(half.rows) || half.rows.length !== 30) problems.push('each half must have 30 order rows');
  }
  if (typeof log.hash !== 'string' || !/^[0-9a-f]{16}$/.test(log.hash)) problems.push('hash missing or malformed');
  return problems;
}

/** Trigger a browser download of the duel log JSON. */
export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `botarena-duel-seed-${log.seed}-${log.botA}-vs-${log.botB}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
