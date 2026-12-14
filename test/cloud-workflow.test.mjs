import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const site = 'http://127.0.0.1:7788';
const env = { ...process.env, CI: 'true', JOBSCOUT_SITE: site, PUBLISH_KEY: 'write-key', NTFY_TOPIC: '', JOBSCOUT_REPORT_URL: '' };

test('cloud runs retain closed applications, migrate older marks, and exclude them from packs and picks', { timeout: 120_000 }, async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'jobscout-workflow-'));
  execFileSync('git', ['clone', '--quiet', '--no-hardlinks', root, scratch]);
  // Overlay the pending code so the isolated runner exercises this change.
  for (const path of ['src', 'api', 'test']) cpSync(join(root, path), join(scratch, path), { recursive: true });
  for (const path of ['profile.json', 'companies.json']) cpSync(join(root, path), join(scratch, path));
  const server = spawn(process.execPath, ['test/fake-vercel.mjs'], { cwd: scratch, env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (server.exitCode === null) {
      const stopped = new Promise((resolve) => server.once('exit', resolve));
      server.kill();
      await stopped;
    }
    assert.equal(dirname(scratch), resolve(tmpdir()));
    rmSync(scratch, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { if (String(data).includes('fake vercel on')) resolve(); });
    server.stderr.on('data', (data) => reject(new Error(String(data))));
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
  const put = async (key, value) => {
    const response = await fetch(`${site}/api/store?key=${encodeURIComponent(key)}`, {
      method: 'POST', headers: { authorization: 'Bearer write-key', 'content-type': 'text/plain' }, body: JSON.stringify(value),
    });
    assert.equal(response.status, 200);
  };
  const get = async (key) => (await (await fetch(`${site}/api/store?key=${encodeURIComponent(key)}`, {
    headers: { authorization: 'Bearer write-key' },
  })).json()).result;
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const candidate = {
    id: 'fixture:1', source: 'Fixture', company: 'Example Candidate', title: 'Senior Full Stack Engineer',
    location: 'Worldwide', url: 'https://example.com/jobs/1', postedAt: now, tags: [],
    description: 'React TypeScript JavaScript Node.js Python AWS PostgreSQL GraphQL FastAPI. We hire globally.',
  };
  const legacy = { ...candidate, id: 'fixture:2', company: 'Example Legacy', url: 'https://example.com/jobs/2' };
  const legacyKey = 'example legacy|senior full stack engineer';
  const records = {
    [legacyKey]: { status: 'applied', at: old },
    'closed|engineer': { status: 'applied', at: old, job: { company: 'Closed', title: 'Engineer', url: 'https://example.com/closed', source: 'Old source' } },
    'older|lost posting': { status: 'applied', at: old },
  };
  for (const [key, mark] of Object.entries(records)) {
    await fetch('http://127.0.0.1:7777', { method: 'POST', headers: { authorization: 'Bearer test-token' },
      body: JSON.stringify(['HSET', 'jobscout:triage', key, JSON.stringify(mark)]) });
  }
  await put('jobscout:state', { seen: {}, jobs: [candidate, legacy] });
  const first = await run(process.execPath, ['src/index.ts', '--no-fetch'], { cwd: scratch, env });
  assert.match(first.stdout, /New since last\s*:\s*2/);
  assert.doesNotMatch(first.stdout, /Example Candidate|Example Legacy/);
  let html = await get('jobscout:report');
  assert.match(html, /CV summary/);
  assert.match(html, /Hiring-manager message/);
  assert.match(html, /data-key="closed\|engineer"/);
  assert.match(html, /older/);
  assert.doesNotMatch(html, /<article[^>]+data-key="example legacy\|/);
  const marks = (await (await fetch(`${site}/api/triage`, { headers: { authorization: 'Bearer write-key' } })).json()).result;
  assert.equal(marks[legacyKey].at, old);
  assert.equal(marks[legacyKey].job.url, legacy.url);
  const state = JSON.parse(await get('jobscout:state'));
  await put('jobscout:state', { ...state, jobs: [candidate] });
  const second = await run(process.execPath, ['src/index.ts', '--no-fetch'], { cwd: scratch, env });
  assert.match(second.stdout, /New since last\s*:\s*0/);
  html = await get('jobscout:report');
  assert.match(html, /data-key="example legacy\|senior full stack engineer"/);
  assert.match(html, /https:\/\/example.com\/jobs\/2/);
  assert.match(html, /Followed up/);

  // Exercise the normal fetching entry point with local HTTP fixtures. The
  // first Himalayas request is limited, then succeeds, and the backup run
  // must read its daily cache without making any further Himalayas requests.
  writeFileSync(join(scratch, 'companies.json'), '{"companies":[]}');
  await put('jobscout:watchlist', [{ ats: 'ashby', token: 'fixture-closed-board', label: 'Private fixture board', careers: 'https://example.com/careers' },
    {ats:'greenhouse',token:'fixture-migrate',label:'Fixture Migrate'}]);
  await put('jobscout:board-cache', { closed: { checked: now, board: { ats: 'ashby', token: 'fixture-closed-board' } } });
  writeFileSync(join(scratch, 'source-fixture.mjs'), `
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const address = new URL(String(url));
  if (address.hostname === '127.0.0.1') return realFetch(url, options);
  if (address.hostname === 'boards-api.greenhouse.io' && address.pathname.includes('/fixture-migrate/')) return new Response('',{status:404,statusText:'Not Found'});
  if (address.hostname === 'jobs.ashbyhq.com' && address.pathname === '/fixture-migrate') return new Response('"organization":{"organizationId":"id","name":"Fixture Migrate","publicWebsite":"https://fixture-migrate.example/","customJobsPageUrl":null,"hostedJobsPageSlug":"fixture-migrate","isDemoOrg":false,"theme":{}}');
  if (address.hostname === 'api.ashbyhq.com' && address.pathname.includes('/fixture-migrate')) return Response.json({jobs:[]});
  if (address.hostname === 'opentome.co') return Response.json({jobs:[{
    id:'ashby:fixture-directory:native-job',company:'Private directory company',title:'Senior Software Engineer',
    locationRaw:'India - Remote',url:'https://jobs.ashbyhq.com/fixture-directory/native-job'
  },{
    id:'ashby:fixture-closed-board:expired-role',company:'Private fixture board',title:'Senior Software Engineer',
    locationRaw:'India - Remote',url:'https://jobs.ashbyhq.com/fixture-closed-board/expired-role'
  }]});
  if (address.hostname === 'api.ashbyhq.com' && address.pathname.includes('/fixture-directory')) return Response.json({jobs:[{
    id:'native-job',title:'Senior Software Engineer',location:'Worldwide',jobUrl:'https://jobs.ashbyhq.com/fixture-directory/native-job',
    publishedAt:new Date().toISOString(),descriptionHtml:'React TypeScript JavaScript Node.js Python AWS PostgreSQL GraphQL FastAPI',employmentType:'FullTime'
  }]});
  if (address.hostname === 'remoteok.com') return Response.json([{
    id:'closed-primary', company:'Closed Primary Fixture', position:'Senior Software Engineer', location:'Worldwide',
    url:'https://jobs.ashbyhq.com/fixture-closed-board/expired-role', date:new Date().toISOString(),
    description:'React TypeScript JavaScript Node.js Python AWS PostgreSQL GraphQL FastAPI', tags:[]
  }]);
  if (address.hostname === 'api.ashbyhq.com' && address.pathname.includes('/fixture-closed-board')) {
    const count = existsSync('closed-board-count.json') ? JSON.parse(readFileSync('closed-board-count.json')) : 0;
    writeFileSync('closed-board-count.json', JSON.stringify(count + 1));
    return existsSync('board-recovered') ? Response.json({jobs:[]}) : new Response('', {status:404,statusText:'Not Found'});
  }
  if (address.hostname !== 'himalayas.app') return new Response('', {status: 503});
  const count = existsSync('himalayas-count.json') ? JSON.parse(readFileSync('himalayas-count.json')) : 0;
  writeFileSync('himalayas-count.json', JSON.stringify(count + 1));
  if (!count) return new Response('', {status: 429, headers: {'Retry-After':'0'}});
  return Response.json({jobs:[{
    guid:'cached-job', title:'Senior Software Engineer', companyName:'Cache Example',
    locationRestrictions:['India'], categories:[], applicationLink:'https://example.com/cache-job',
    description:'React TypeScript JavaScript Node.js Python AWS PostgreSQL GraphQL FastAPI',
    pubDate:Date.now()/1000, expiryDate:Date.now()/1000+86400,
    employmentType:'Part Time', minSalary:50, maxSalary:70, currency:'USD', salaryPeriod:'hourly'
  }]});
};`);
  const fetching = await run(process.execPath, ['--import', './source-fixture.mjs', 'src/index.ts'], { cwd: scratch, env });
  assert.match(fetching.stdout, /Himalayas:\s*1/);
  assert.doesNotMatch(fetching.stdout, /Private fixture board|fixture-closed-board|Private directory company|fixture-directory/);
  assert.ok(JSON.parse(await get('jobscout:watchlist')).some(w => w.token === 'fixture-directory'));
  const paused = JSON.parse(await get('jobscout:board-health'));
  assert.equal(paused['ashby:fixture-closed-board'].status, 404);
  assert.equal(paused['greenhouse:fixture-migrate'].replacement,'ashby:fixture-migrate');
  assert.ok(JSON.parse(await get('jobscout:watchlist')).some(w => w.ats === 'ashby' && w.token === 'fixture-migrate'));
  assert.equal(JSON.parse(readFileSync(join(scratch, 'closed-board-count.json'))), 1);
  assert.equal(JSON.parse(await get('jobscout:board-cache')).closed, undefined);
  const cached = JSON.parse(await get('jobscout:himalayas-cache'));
  assert.equal(cached.jobs.length, 1);
  assert.ok(cached.jobs[0].expiresAt);
  assert.equal(cached.jobs[0].employmentType, 'Part Time');
  html = await get('jobscout:report');
  const freelance = html.match(/<details class="sec" id="freelance"[\s\S]*?(?=<details class="sec"|<\/main>)/)?.[0];
  assert.match(freelance, /Cache Example/);
  assert.match(freelance, /USD \$50-\$70\/hour/);
  assert.match(html, /Private fixture board/);
  assert.match(html, /Private directory company/);
  assert.match(html, /id="portals"/);
  assert.doesNotMatch(html, /Closed Primary Fixture|fixture-closed-board\/expired-role/);
  assert.match(html, /automatic retry [^<]+ IST/);
  assert.doesNotMatch(html.match(/<p class="warn">([\s\S]*?)<\/p>/)?.[1] ?? '', /Private fixture board/);
  assert.doesNotMatch(html.match(/<p class="warn">([\s\S]*?)<\/p>/)?.[1] ?? '', /Fixture Migrate/);
  const requests = JSON.parse(readFileSync(join(scratch, 'himalayas-count.json')));
  assert.equal(requests, 13);
  const backup = await run(process.execPath, ['--import', './source-fixture.mjs', 'src/index.ts'], { cwd: scratch, env });
  assert.match(backup.stdout, /Himalayas:\s*1/);
  assert.match(backup.stdout, /New since last\s*:\s*0/);
  assert.equal(JSON.parse(readFileSync(join(scratch, 'himalayas-count.json'))), requests);
  assert.equal(JSON.parse(readFileSync(join(scratch, 'closed-board-count.json'))), 1);
  paused['ashby:fixture-closed-board'].retryAt = old;
  await put('jobscout:board-health', paused);
  writeFileSync(join(scratch, 'board-recovered'), '');
  const recovered = await run(process.execPath, ['--import', './source-fixture.mjs', 'src/index.ts'], { cwd: scratch, env });
  assert.match(recovered.stdout, /New since last\s*:\s*1/);
  assert.equal(JSON.parse(readFileSync(join(scratch, 'closed-board-count.json'))), 2);
  assert.equal(JSON.parse(await get('jobscout:board-health'))['ashby:fixture-closed-board'], undefined);
  assert.doesNotMatch(await get('jobscout:report'), /Private fixture board/);
  for (const path of ['data', 'out', 'drafts']) assert.equal(existsSync(join(scratch, path)), false);
});
