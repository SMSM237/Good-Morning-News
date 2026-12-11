// Independent 07:00 entry point: intentionally imports no collector, model or legacy worker.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink, lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const workerDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = dirname(workerDirectory);
const koreaDate = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const allowedCode = value => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : 'INVALID_SERVER_RESPONSE';

async function acquireNotifierLock(path, now) {
  const token = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = await open(path, 'wx');
      try { await file.writeFile(JSON.stringify({ token, pid: process.pid, startedAt: now.toISOString() })); }
      finally { await file.close(); }
      return token;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = await lstat(path);
      if (stat.isSymbolicLink() || now.valueOf() - stat.mtimeMs < 10 * 60_000) return null;
      // HTTP/request budget is <2min; old local lock is recoverable. Server atomic claims
      // remain authoritative if a suspended process resumes after this lease expires.
      const oldPath = `${path}.stale-${randomUUID()}`;
      try { await rename(path, oldPath); await unlink(oldPath); }
      catch (renameError) { if (renameError.code !== 'ENOENT') return null; }
    }
  }
  return null;
}

async function releaseNotifierLock(path, token) {
  try { const current = JSON.parse(await readFile(path, 'utf8')); if (current.token === token) await unlink(path); }
  catch { /* Never delete another owner's or unreadable lock. */ }
}

function safeResult(body, date, now, status) {
  const result = { ok: body?.ok === true, editionDate: date, at: now.toISOString(), httpStatus: status, code: allowedCode(body?.code), physicalDisplay: 'unverified' };
  for (const key of ['accepted','attempted','pushServiceAccepted','retryable','expired','unknown','receiptErrors','active','eligible','alreadyAccepted']) if (Number.isSafeInteger(body?.[key]) && body[key] >= 0) result[key] = body[key];
  if (body?.notice === 'ready' || body?.notice === 'delay') result.notice = body.notice;
  if (status < 200 || status >= 300 || !['PUSH_SERVICE_ACCEPTED','ALREADY_ACCEPTED'].includes(result.code)) result.ok = false;
  return result;
}

export async function notifyEdition({ date, now = new Date(), testId = null, env = process.env, dataDirectory = join(workerDirectory, 'data'), fetcher = fetch } = {}) {
  date ??= koreaDate(now);
  const initial = { ok: false, editionDate: date, at: now.toISOString(), physicalDisplay: 'unverified' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || koreaDate(now) !== date || (testId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(testId))) return { ...initial, code: 'INVALID_NOTIFICATION_ARGUMENT' };
  const seconds = (now.valueOf() - Date.parse(`${date}T00:00:00+09:00`)) / 1000;
  if (!testId && (seconds < 7 * 3600 || seconds > 12 * 3600)) return { ...initial, code: 'NOTIFICATION_WINDOW_CLOSED' };
  let target;
  const token = env.DIGEST_INGEST_TOKEN || env.INGEST_TOKEN;
  try {
    target = new URL(env.DIGEST_API_URL);
    const loopback = ['127.0.0.1','localhost','[::1]'].includes(target.hostname);
    if (target.username || target.password || (!loopback && (!env.DIGEST_ALLOWED_HOST || target.hostname !== env.DIGEST_ALLOWED_HOST)) || (target.protocol !== 'https:' && !(target.protocol === 'http:' && loopback)) || !token) throw new Error('invalid');
    target = new URL('/api/push/send', target.origin).href;
  } catch { return { ...initial, code: 'INVALID_SERVICE_CONFIGURATION' }; }
  await mkdir(dataDirectory, { recursive: true });
  const lockPath = join(dataDirectory, 'notify.lock');
  let lock;
  try { lock = await acquireNotifierLock(lockPath, now); }
  catch { return { ...initial, code: 'NOTIFIER_LOCK_UNAVAILABLE' }; }
  if (!lock) return { ...initial, code: 'NOTIFIER_BUSY' };
  let result;
  try {
    try {
      const response = await fetcher(target, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ digestDate: date, ...(testId ? { force: true, testId } : {}) }), signal: AbortSignal.timeout(65_000) });
      const text = await response.text();
      if (text.length > 16384) throw new Error('invalid response');
      result = safeResult(JSON.parse(text), date, now, response.status);
    } catch { result = { ...initial, code: 'TRANSPORT_OUTCOME_UNKNOWN' }; }
    const receiptPath = join(dataDirectory, `${date}${testId ? `.test-${testId}` : ''}.notify.json`);
    const temporary = `${receiptPath}.tmp-${randomUUID()}`;
    try {
      const file = await open(temporary, 'wx');
      try { await file.writeFile(JSON.stringify(result, null, 2)); await file.sync(); } finally { await file.close(); }
      await rename(temporary, receiptPath);
    } catch {
      result = { ...result, ok: false, code: 'LOCAL_RECEIPT_WRITE_FAILED' };
      try { await unlink(temporary); } catch { /* Retain original receipt. */ }
    }
    return result;
  } finally { await releaseNotifierLock(lockPath, lock); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let localEnv = {};
  try { localEnv = parseEnv(await readFile(join(projectDirectory, '.env.local'), 'utf8')); } catch { /* Explicit process env is sufficient. */ }
  const args = process.argv.slice(2);
  const value = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
  const unknown = args.some((arg, index) => arg.startsWith('--') && !['--date','--test-id'].includes(arg)) || args.some((arg, index) => ['--date','--test-id'].includes(arg) && (!args[index + 1] || args[index + 1].startsWith('--')));
  const result = unknown ? { ok: false, code: 'INVALID_NOTIFICATION_ARGUMENT' } : await notifyEdition({ date: value('--date'), testId: value('--test-id') ?? null, env: { ...localEnv, ...process.env } });
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = result.ok ? 0 : 1;
}
