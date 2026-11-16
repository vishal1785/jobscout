import test from 'node:test';
import assert from 'node:assert/strict';
import { himalayas } from '../src/sources.ts';

const now = Date.parse('2026-11-13T02:00:00Z');
const posting = (id, expiry = now / 1000 + 86_400) => ({
  guid: id, title: 'Senior Engineer', companyName: 'Example',
  applicationLink: `https://himalayas.app/companies/example/jobs/${id}`,
  description: 'React TypeScript', locationRestrictions: ['India'], categories: [],
  pubDate: now / 1000 - 60, expiryDate: expiry,
});

test('a 429 retries the same page after Retry-After and sends the optional key', async () => {
  const urls = [], waits = [], headers = [];
  let count = 0;
  const cache = {};
  const jobs = await himalayas({ cache, apiKey: 'fixture-key', now: () => now,
    sleep: async (ms) => { waits.push(ms); },
    request: async (url, options) => {
      urls.push(url); headers.push(options.headers);
      if (count++ === 0) return new Response('', { status: 429, headers: { 'Retry-After': '3' } });
      return Response.json({ jobs: [posting(`job-${count}`)] });
    },
  });
  assert.equal(urls[0], urls[1]);
  assert.ok(waits.includes(3000));
  assert.ok(waits.filter(ms => ms === 1500).length > 0);
  assert.equal(headers[0].authorization, 'Bearer fixture-key');
  assert.ok(jobs.length > 0);
  assert.equal(cache.fetchedAt, new Date(now).toISOString());
});

test('the daily cache avoids all network calls and filters expired jobs', async () => {
  const cache = { scope: 'engineering-and-sidework-v1', fetchedAt: new Date(now - 3600_000).toISOString(), jobs: [
    { id: 'open', expiresAt: new Date(now + 3600_000).toISOString() },
    { id: 'expired', expiresAt: new Date(now - 1).toISOString() },
  ] };
  const jobs = await himalayas({ cache, now: () => now, request: async () => { throw new Error('cache must avoid requests'); } });
  assert.deepEqual(jobs.map(j => j.id), ['open']);
});

test('dedicated part-time and contract searches retain employment type and reuse only the expanded cache', async () => {
  const urls = [];
  const cache = { fetchedAt: new Date(now - 1000).toISOString(), jobs: [] };
  const jobs = await himalayas({ cache, now: () => now, sleep: async () => {}, request: async url => {
    urls.push(new URL(url));
    const isSideWork = new URL(url).searchParams.has('employment_type');
    return Response.json({ jobs: isSideWork ? [{ ...posting('side-only'), employmentType: 'Part Time',
      minSalary: 50, maxSalary: 70, currency: 'USD', salaryPeriod: 'hourly' }] : [] });
  } });
  assert.ok(urls.some(url => url.searchParams.get('employment_type') === 'Part Time,Contractor'));
  assert.ok(urls.every(url => url.searchParams.get('country') === 'India'));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].employmentType, 'Part Time');
  assert.equal(jobs[0].salary, '50-70 USD hourly');
  assert.equal(jobs[0].sourceUrl, 'https://himalayas.app');
  assert.equal(cache.scope, 'engineering-and-sidework-v1');
});

test('a later rate limit keeps earlier pages and does not cache an incomplete walk', async () => {
  const warnings = [], waits = [];
  let calls = 0;
  const cache = {};
  const jobs = await himalayas({ cache, now: () => now, onWarning: text => warnings.push(text),
    sleep: async (ms) => { waits.push(ms); },
    request: async () => ++calls === 1
      ? Response.json({ jobs: Array.from({ length: 20 }, (_, i) => posting(`job-${i}`)) })
      : new Response('', { status: 429, headers: { 'Retry-After': '1' } }),
  });
  assert.equal(jobs.length, 20);
  assert.equal(calls, 4);
  assert.equal(waits.filter(ms => ms === 1000).length, 2);
  assert.match(warnings[0], /429/);
  assert.equal(cache.fetchedAt, undefined);
});

test('a long cooldown ends the source without retrying early', async () => {
  let calls = 0;
  const waits = [];
  await assert.rejects(himalayas({ now: () => now, sleep: async ms => waits.push(ms),
    request: async () => { calls++; return new Response('', { status: 429, headers: { 'Retry-After': '3600' } }); },
  }), /429/);
  assert.equal(calls, 1);
  assert.equal(waits.length, 0);
});

test('HTTP-date Retry-After is honored and a first-page failure is reported', async () => {
  const waits = [];
  let calls = 0;
  await assert.rejects(himalayas({ now: () => now, sleep: async ms => waits.push(ms),
    request: async () => {
      calls++;
      return new Response('', { status: 429, headers: { 'Retry-After': new Date(now + 5000).toUTCString() } });
    },
  }), /429/);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [5000, 5000]);
});

test('a public 429 without Retry-After waits a minute and never sends an empty bearer token', async () => {
  const waits = [];
  await assert.rejects(himalayas({ apiKey: '', now: () => now, sleep: async ms => waits.push(ms),
    request: async (_, options) => {
      assert.equal(options.headers.authorization, undefined);
      return new Response('', { status: 429 });
    },
  }), /429/);
  assert.deepEqual(waits, [60_000, 60_000]);
});
