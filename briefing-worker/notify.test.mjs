import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { notifyEdition } from './notify.mjs';

const date = '2026-10-26';
const now = new Date('2026-10-26T07:00:00+09:00');
const env = { DIGEST_API_URL: 'https://briefing.example.com/api/ingest', DIGEST_ALLOWED_HOST: 'briefing.example.com', DIGEST_INGEST_TOKEN: 'test-secret-never-log' };
const response = () => Response.json({ ok: true, code: 'PUSH_SERVICE_ACCEPTED', accepted: 2, attempted: 2, pushServiceAccepted: 2, notice: 'ready', physicalDisplay: 'unverified' });

test('independent notifier ignores a live collector lock and persists a reopenable receipt', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'briefing-notify-'));
  try {
    await writeFile(join(dir, 'collector.lock'), JSON.stringify({ pid: process.pid }));
    let sent;
    const result = await notifyEdition({ date, now, env, dataDirectory: dir, fetcher: async (url, init) => { sent = { url, init }; return response(); } });
    assert.equal(result.ok, true);
    assert.equal(sent.url, 'https://briefing.example.com/api/push/send');
    assert.equal(sent.init.headers.authorization, 'Bearer test-secret-never-log');
    assert.deepEqual(JSON.parse(sent.init.body), { digestDate: date });
    const receipt = JSON.parse(await readFile(join(dir, `${date}.notify.json`), 'utf8'));
    assert.equal(receipt.accepted, 2);
    assert.equal(receipt.physicalDisplay, 'unverified');
    assert.doesNotMatch(JSON.stringify(receipt), /test-secret|endpoint|p256dh/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('simultaneous notifier invocations do not both make a request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'briefing-notify-'));
  try {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let calls = 0;
    const first = notifyEdition({ date, now, env, dataDirectory: dir, fetcher: async () => { calls++; await gate; return response(); } });
    while (calls === 0) await new Promise(resolve => setTimeout(resolve, 5));
    const second = await notifyEdition({ date, now, env, dataDirectory: dir, fetcher: async () => { calls++; return response(); } });
    assert.equal(second.code, 'NOTIFIER_BUSY');
    release();
    assert.equal((await first).ok, true);
    assert.equal(calls, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('window closure makes no network call, while an explicit test ID is permitted outside it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'briefing-notify-'));
  try {
    let calls = 0, body;
    const fetcher = async (_, init) => { calls++; body = JSON.parse(init.body); return response(); };
    assert.equal((await notifyEdition({ date, now: new Date('2026-10-26T15:00:00+09:00'), env, dataDirectory: dir, fetcher })).code, 'NOTIFICATION_WINDOW_CLOSED');
    assert.equal(calls, 0);
    assert.equal((await notifyEdition({ date, now: new Date('2026-10-26T15:00:00+09:00'), testId: '9e3e80d9-95f0-4b0f-a789-6e33e53e5b7e', env, dataDirectory: dir, fetcher })).ok, true);
    assert.equal(body.force, true);
    assert.equal(body.testId, '9e3e80d9-95f0-4b0f-a789-6e33e53e5b7e');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('backend rejection and ambiguous transport errors remain non-success and redact raw errors', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'briefing-notify-'));
  try {
    const rejected = await notifyEdition({ date, now, env, dataDirectory: dir, fetcher: async () => Response.json({ ok: false, code: 'NO_ACTIVE_TARGETS', error: 'private-provider-info' }, { status: 409 }) });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, 'NO_ACTIVE_TARGETS');
    const failed = await notifyEdition({ date, now, env, dataDirectory: dir, fetcher: async () => { throw new Error('test-secret-never-log'); } });
    assert.equal(failed.ok, false);
    assert.equal(failed.code, 'TRANSPORT_OUTCOME_UNKNOWN');
    assert.doesNotMatch(JSON.stringify(failed), /test-secret/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('requires an approved HTTPS service origin and refuses credential forwarding elsewhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'briefing-notify-'));
  try {
    const result = await notifyEdition({ date, now, env: { ...env, DIGEST_API_URL: 'https://attacker.example/api/ingest' }, dataDirectory: dir, fetcher: async () => { throw new Error('must not call'); } });
    assert.equal(result.code, 'INVALID_SERVICE_CONFIGURATION');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
