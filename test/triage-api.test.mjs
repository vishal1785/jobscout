import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.KV_REST_API_URL = 'https://kv.example.test';
process.env.KV_REST_API_TOKEN = 'fixture-token';
process.env.REPORT_KEY = 'fixture-read';
process.env.PUBLISH_KEY = 'fixture-publish';
const { default: handler } = await import('../api/triage.js');
const records = new Map();
let conflicts = 0;
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://kv.example.test');
  const [command, ...args] = JSON.parse(options.body);
  let result;
  if (command === 'HGET') result = records.get(args[1]) ?? null;
  else if (command === 'HGETALL') result = [...records].flat();
  else if (command === 'EVAL') {
    const [, , , key, previous, next] = args;
    if ((records.get(key) ?? '') !== previous) { conflicts++; result = 0; }
    else {
      if (next) records.set(key, next);
      else records.delete(key);
      result = 1;
    }
  } else throw new Error(`Unexpected command ${command}`);
  return Response.json({ result });
};

const key = 'example|senior engineer';
const job = { company: 'Example', title: 'Senior Engineer', url: 'https://example.com/job', source: 'Fixture' };
async function call(status, extra = {}, token = 'fixture-read') {
  const bytes = Buffer.from(JSON.stringify({ key, status, ...extra }));
  const req = Readable.from([bytes.subarray(0, 5), bytes.subarray(5)]);
  req.method = 'POST';
  req.headers = { authorization: `Bearer ${token}` };
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await handler(req, res);
  return res;
}

test('the endpoint stores snapshots, preserves dates, handles concurrent progress and undo', async () => {
  assert.equal((await call('applied', { job }, '')).code, 404);
  assert.equal((await call('applied', { job }, 'fixture-publish')).code, 404);
  assert.equal((await call('applied', { job: { ...job, url: 'javascript:alert(1)' } })).code, 400);
  assert.equal((await call('applied', { job: { ...job, title: 'Wrong job' } })).code, 400);
  const first = await call('applied', { job });
  assert.equal(first.code, 200);
  assert.equal(first.body.mark.job.title, job.title);
  assert.equal((await call('applied', { job })).body.mark.appliedAt, first.body.mark.appliedAt);
  const responses = await Promise.all([call('replied'), call('followed-up')]);
  assert.ok(responses.every(r => r.code === 200));
  const final = JSON.parse(records.get(key));
  assert.equal(final.status, 'replied');
  assert.ok(final.followedUpAt);
  assert.equal(final.appliedAt, first.body.mark.appliedAt);
  assert.ok(conflicts > 0, 'a concurrent write exercises the retry');
  assert.equal((await call('applied', { job })).body.mark.status, 'replied');
  assert.equal((await call('dismissed', { job })).code, 409);
  assert.equal(JSON.parse(records.get(key)).status, 'replied');
  assert.equal((await call('undo')).code, 200);
  assert.equal(records.has(key), false);
  assert.equal((await call('replied')).code, 409);
});

test('the runner can enrich a legacy mark without resetting dates or recreating an undone mark', async () => {
  const legacy = { status: 'applied', at: '2026-10-01T00:00:00.000Z' };
  records.set(key, JSON.stringify(legacy));
  assert.equal((await call('enrich', { job })).code, 404);
  const saved = await call('enrich', { job }, 'fixture-publish');
  assert.equal(saved.code, 200);
  assert.equal(saved.body.mark.at, legacy.at);
  assert.equal(saved.body.mark.job.url, job.url);
  await call('undo');
  assert.equal((await call('enrich', { job }, 'fixture-publish')).body.mark, null);
  assert.equal(records.has(key), false);
});
