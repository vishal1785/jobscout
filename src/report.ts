/**
 * The daily report: one self-contained HTML file, no network, opens in a browser.
 * Styled to match the resume site so the whole job hunt looks like one thing.
 */
import type { Scored } from './score.ts';
import type { Unwatched } from './companies.ts';
import { jobKey, type SourceHealth } from './sources.ts';
import { slug } from './tailor.ts';
import { istDate, istDateTime } from './time.ts';
import { todaysPicks } from './picks.ts';
import { applyLink } from './forms.ts';
import { applicationDrafts } from './answers.ts';
import { jobVerdict } from './verdict.ts';
import { freelanceLists, sideWork } from './freelance.ts';
import { followUpDue, jobSnapshot, STATUS_LABELS, type Mark, type SavedJob } from './tracker.js';

type TrackedJob = Mark & { key?: string; job: SavedJob };

const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// escaping the text is not enough for an href: a posting that arrived with a
// javascript: or data: URL would still run when clicked. Only http(s) is a link.
const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? esc(u) : '');

const ELIG_LABEL: Record<string, string> = {
  worldwide: 'Worldwide',
  india: 'India',
  friendly: 'Region OK',
  unclear: 'Unclear',
  restricted: 'Restricted',
};

function card(j: Scored, isNew: boolean, packed: boolean, profile: any, pack?: string, foundAt?: string): string {
  const age = Math.round((Date.now() - new Date(j.postedAt).getTime()) / 86_400_000);
  // posted is a date only: several sources send midnight UTC for "today", which
  // would read as a precise 05:30 IST. Found is when this tool first saw it.
  const posted = istDate(j.postedAt);
  const found = foundAt ? istDateTime(foundAt) : '';
  const form = j.source === 'Himalayas' ? j.url : applyLink(j);
  const work = sideWork(j, profile);
  const verdict = jobVerdict(j, profile);
  const outreach = applicationDrafts(j, profile);
  return `
  <article class="job ${j.eligibility}" data-key="${esc(jobKey(j))}" data-job="${esc(JSON.stringify(jobSnapshot(j)))}">
    <div class="top">
      <div>
        <h3>${esc(j.title)} ${isNew ? '<span class="new">new</span>' : ''}</h3>
        <p class="meta">${esc(j.company)} &middot; ${esc(j.location || 'Remote')} &middot; ${safeUrl(j.sourceUrl) ? `<a href="${safeUrl(j.sourceUrl)}" target="_blank" rel="noopener">${esc(j.source)}</a>` : esc(j.source)}</p>
        <p class="times">${posted ? `Posted ${esc(posted)} (${age <= 0 ? 'today' : age + 'd ago'})` : 'Posting date unknown'}${found ? ` &middot; Found ${esc(found)}` : ''}</p>
      </div>
      <div class="right">
        <span class="score">${j.score}</span>
        <span class="elig ${j.eligibility}">${ELIG_LABEL[j.eligibility]}</span>
      </div>
    </div>
    <p class="verdict"><strong>${verdict.label}</strong> &middot; ${esc(verdict.reason)}</p>
    <p class="pay ${verdict.pay}">${esc(verdict.payText)}</p>
    ${work ? `<p class="times">${esc(work.kind)} &middot; ${esc(work.hours)}</p>` : ''}
    ${j.salary ? `<p class="salary">${esc(j.salary)}</p>` : ''}
    ${j.matched.length ? `<p class="kw">${j.matched.slice(0, 12).map((m) => `<span>${esc(m)}</span>`).join('')}</p>` : ''}
    ${j.gaps.length ? `<p class="gaps">gaps: ${j.gaps.slice(0, 6).map(esc).join(', ')}</p>` : ''}
    <p class="why">${esc(j.eligibilityWhy)}</p>
    <p class="actions">
      ${form ? `<a class="btn" href="${safeUrl(form)}" target="_blank" rel="noopener">Application form</a>` : ''}
      <a class="btn${form ? ' ghost' : ''}" href="${safeUrl(j.directUrl ?? j.url)}" target="_blank" rel="noopener">${j.directUrl ? 'Company posting' : 'Open posting'}</a>
      ${j.directUrl ? `<a class="btn ghost" href="${safeUrl(j.url)}" target="_blank" rel="noopener">Listing</a>` : ''}
      <a class="btn ghost" href="${safeUrl(outreach.searchUrl)}" target="_blank" rel="noopener">Find hiring manager</a>
      ${packed && !pack ? `<a class="btn ghost" href="../drafts/${esc(slug(j))}.md">Prep pack</a>` : ''}
      <span class="marks">
        <button type="button" class="mark" data-status="applied">Applied</button>
        <button type="button" class="mark" data-status="dismissed">Not interested</button>
      </span>
    </p>
    ${pack ? `<details class="pack"><summary>Prep pack: drafted answers and letter</summary><pre>${esc(pack)}</pre></details>` : ''}
  </article>`;
}

const byNewest = (a: Scored, b: Scored) =>
  new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime();

function trackerRow(entry: TrackedJob): string {
  const key = entry.key ?? jobKey(entry.job);
  const { job, ...mark } = entry;
  const url = safeUrl(job.url);
  const title = url ? `<a href="${url}" target="_blank" rel="noopener">${esc(job.title)}</a>` : esc(job.title);
  const applied = entry.status === 'dismissed' ? `Hidden ${istDateTime(entry.at)}` : `Applied ${istDateTime(entry.appliedAt ?? entry.at)}`;
  const progress = entry.status !== 'dismissed' ? ['replied', 'interview', 'rejected'].map((status) =>
    `<button type="button" class="mark" data-status="${status}"${status === entry.status ? ' disabled' : ''}>${STATUS_LABELS[status]}</button>`).join('') : '';
  return `<li data-key="${esc(key)}" data-job="${esc(JSON.stringify(job))}" data-mark="${esc(JSON.stringify(mark))}">
    ${title}<span>${esc(job.company)}${job.source ? ` &middot; ${esc(job.source)}` : ''}</span>
    <p class="times">${esc(STATUS_LABELS[entry.status])} &middot; ${esc(applied)}${entry.followedUpAt ? ` &middot; Followed up ${esc(istDateTime(entry.followedUpAt))}` : ''}</p>
    <div class="tracker-actions">${followUpDue(entry) ? '<button type="button" class="mark" data-status="followed-up">Followed up</button>' : ''}${progress}
      <button type="button" class="mark" data-status="undo">Undo</button>
    </div></li>`;
}

export function buildReport(
  jobs: Scored[], newIds: Set<string>, profile: any, stats: any,
  packs: Map<string, string> = new Map(),
  seen: Record<string, string> = {},
  unwatched: Unwatched[] = [],
  marked: TrackedJob[] = [],
): string {
  // jobs based in India get their own tab, with a lower bar: an office or hybrid
  // role in India is open to him in a way most "remote" roles are not
  const global = jobs.filter((j) => j.eligibility !== 'india');
  const strong = global.filter((j) => j.score >= profile.thresholds.strong).sort(byNewest);
  const worth = global.filter((j) => j.score >= profile.thresholds.worthALook && j.score < profile.thresholds.strong).sort(byNewest);
  const india = jobs
    .filter((j) => j.eligibility === 'india' && j.score >= (profile.thresholds.india ?? profile.thresholds.worthALook))
    .sort(byNewest);
  const restricted = jobs
    .filter((j) => j.eligibility === 'restricted' && j.score > 12)
    .sort(byNewest)
    .slice(0, 15);

  // each section folds away (plain <details>, no script)
  const tabs: Array<{ id: string; title: string; count: number }> = [];
  const fold = (id: string, title: string, count: number, open: boolean, body: string) => {
    tabs.push({ id, title, count });
    return `
    <details class="sec" id="${id}"${open ? ' open' : ''}>
      <summary><h2>${title} <span class="count">${count}</span></h2></summary>
      ${body}
    </details>`;
  };
  const section = (id: string, title: string, note: string, list: Scored[], open = true) => fold(id, title, list.length, open, `
      <p class="note">${note}</p>
      ${list.length ? list.map((j) => card(j, newIds.has(j.id), j.score >= profile.thresholds.pack, profile, packs.get(j.id), seen[j.id])).join('') : '<p class="empty">Nothing today.</p>'}`);

  // the morning read is the picks; every full list is folded under them and
  // stays there for the days with time to spare
  const picks = todaysPicks(jobs, seen, profile);
  const side = freelanceLists(jobs, profile);
  const hourly = profile.freelance?.targetHourlyUSD ?? 50;
  const sideCards = (list: Scored[]) => list.map(j => card(j, newIds.has(j.id), j.score >= profile.thresholds.pack, profile, packs.get(j.id), seen[j.id])).join('');
  const portals = (profile.freelance?.portals ?? []).filter((portal: any) => safeUrl(portal.url));
  const due = marked.filter((mark) => followUpDue(mark));

  // built in page order, so the tab bar can list them afterwards
  const body = [
    fold('followup', 'Follow up', due.length, due.length > 0, `
      <p class="note">Applied at least seven days ago and awaiting a reply. After sending one follow-up, mark Followed up.</p>
      <ul class="hand" id="followup-list">${due.map(trackerRow).join('')}</ul>`),
    section('picks', 'Today\'s top picks', 'Found since yesterday, best first, at most two per company. This is the list to act on; everything below is folded.', picks.world),
    section('indiapicks', 'India top picks', 'The same, for roles based in India.', picks.india),
    fold('freelance', 'Freelance &amp; part-time', side.target.length + side.unknown.length, true, `
      <p class="note">Remote side work for India, including worldwide and Asia listings. Target $${esc(String(hourly))}/hour before fees, up to ${esc(String(profile.freelance?.maxWeeklyHours ?? 20))} stated hours/week. Confirm the schedule before applying. Applied and hidden jobs stay excluded.</p>
      <div data-rate-group>
      <h3 class="group">Around $${esc(String(hourly))}/hour or above <span class="count" data-rate-count>${side.target.length}</span></h3>
      <p class="note">A range may reach the target only at its upper end. The card shows both figures.</p>
      ${side.target.length ? sideCards(side.target) : '<p class="empty">No matching hourly offers today.</p>'}
      </div>
      <details class="rate-unknown" data-rate-group><summary>Rate to confirm (<span data-rate-count>${side.unknown.length}</span>)</summary>
        <p class="note">Relevant side work without a clear USD hourly offer. Fixed-price and other-currency pay need a quote or confirmation.</p>
        ${side.unknown.length ? sideCards(side.unknown) : '<p class="empty">Nothing today.</p>'}
      </details>
      ${portals.length ? `<details class="portal-list"><summary>Freelance portals to set up (${portals.length})</summary>
        <p class="note">These portals need your profile or screening. Their private listings are not part of the automatic job count. Check each client's location, hours and net rate.</p>
        <ul class="hand">${portals.map((portal: any) => `<li><a href="${safeUrl(portal.url)}" target="_blank" rel="noopener">${esc(portal.name)}</a><p>${esc(portal.note)}</p></li>`).join('')}</ul>
      </details>` : ''}`),
    section('strong', 'All strong matches', 'Every strong match still open, newest first. Check the role is still open before writing anything.', strong, false),
    section('worth', 'All worth a look', 'Decent overlap, or a gap you can answer honestly. Newest first, like every list here.', worth, false),
    section('india', 'All based in India', 'Roles located in India, remote, hybrid or in an office: no visa or time-zone question. The location says whether it means moving.', india, false),
    section('geo', 'Good role, wrong geography', 'Scored down because the posting reads as country-restricted. Occasionally worth an email asking whether they hire from India.', restricted, false),
  ];
  body.push(fold('marked', 'Applied &amp; hidden', marked.length, false, `
      <p class="note">Application history, including closed postings. Update a response here, or use Undo to restore a job.</p>
      <ul class="hand" id="marked-list">${marked.map(trackerRow).join('')}</ul>`));
  if (unwatched.length) body.push(fold('hand', 'Check by hand', unwatched.length, false, `
      <p class="note">Companies to check on their own careers pages. Missing boards show when they will be checked again.</p>
      <ul class="hand">${unwatched.map((u) => `<li>${safeUrl(u.careers) ? `<a href="${safeUrl(u.careers)}" target="_blank" rel="noopener">${esc(u.name)}</a>` : esc(u.name)} <span>${esc(u.why)}</span></li>`).join('')}</ul>`));

  const extraPortals = (profile.portals ?? []).filter((portal: any) => safeUrl(portal.url));
  if (extraPortals.length) body.push(fold('portals', 'Additional job portals', extraPortals.length, false, `
    <p class="note">Additional places to search. Manual listings are not included in fetched job counts.</p>
    <ul class="hand">${extraPortals.map((portal: any) => `<li><a href="${safeUrl(portal.url)}" target="_blank" rel="noopener">${esc(portal.name)}</a><span>${esc(portal.note)}</span></li>`).join('')}</ul>`));
  const nav = tabs.map((t) => `<a href="#${t.id}">${t.title} <b>${t.count}</b></a>`).join('');

  // a job site that returns nothing has usually changed its page or its API,
  // and the run carries on without it; say so where it will be seen. A company
  // board with no openings is normal, so boards count only when they fail.
  const down = ((stats.health ?? []) as SourceHealth[]).filter((h) => {
    // Missing boards have a manual link and retry date. Keep temporary errors
    // in the warning band rather than presenting them as closed boards.
    if (h.board && [404, 410].includes(h.status ?? 0) && h.replacement) return false;
    if (h.board && [404, 410].includes(h.status ?? 0)
      && unwatched.some(u => u.name === h.name.slice(h.name.indexOf(':') + 1))) return false;
    return h.error || h.warning || (!h.board && !h.discovery && h.count === 0);
  });
  const warn = down.length
    ? `<p class="warn">${down.map((h) => h.warning ? `${esc(h.name)} returned ${h.count} jobs. ${esc(h.warning)}`
      : h.error ? `${esc(h.name)} could not be read (${esc(h.error)}).`
      : `${esc(h.name)} returned no jobs.`).join(' ')} Failed or incomplete sources will be checked on a later run.</p>`
    : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Job scout - ${istDate(Date.now())}</title>
<style>
  :root{ --rail:#0F3B33; --mint:#5FCBA8; --ink:#16211E; --soft:#5C6B67; --line:#DCE5E2;
         --wash:#F3F7F5; --paper:#fff; --warn:#B45309; --mono:ui-monospace,'Cascadia Mono',Consolas,monospace;
         --sans:'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',sans-serif; color-scheme:light; }
  *{box-sizing:border-box} body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--sans);line-height:1.55}
  header{background:var(--rail);color:#E4F0EC;padding:26px clamp(18px,4vw,48px)}
  header h1{margin:0;font-size:1.5rem;letter-spacing:-.02em}
  header p{margin:6px 0 0;font-family:var(--mono);font-size:12px;color:#A9C7BE}
  main{max-width:1000px;margin:0 auto;padding:0 clamp(18px,4vw,48px) 64px}
  .tabs{position:sticky;top:0;z-index:5;background:var(--paper);border-bottom:1px solid var(--line);
        display:flex;gap:4px;overflow-x:auto;padding:8px clamp(18px,4vw,48px);scrollbar-width:none}
  .tabs a{flex:none;font-family:var(--mono);font-size:12px;text-decoration:none;color:var(--rail);
          padding:6px 10px;border:1px solid var(--line);border-radius:999px;white-space:nowrap}
  .tabs a b{font-weight:600;color:var(--soft);margin-left:4px}
  .tabs a:hover{background:var(--wash)}
  .sec{margin-top:40px;scroll-margin-top:56px}
  .job.india{border-left-color:#E0A458}
  .elig.india{color:#A45F12}
  .sec>summary{list-style:none;cursor:pointer}
  .sec>summary::-webkit-details-marker{display:none}
  h2{font-family:var(--mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--rail);margin:0;
     border-bottom:1px solid var(--line);padding-bottom:8px;display:flex;justify-content:space-between}
  h2::before{content:'\\25B8';display:inline-block;width:1.4em;transition:transform .15s}
  .sec[open] h2::before{transform:rotate(90deg)}
  h2 .count{margin-left:auto}
  .warn{margin:24px 0 0;padding:10px 14px;background:#FDF3E1;border-left:4px solid var(--warn);color:#7A3E06;font-size:13.5px}
  .times{margin:2px 0 0;font-family:var(--mono);font-size:11.5px;color:var(--soft)}
  .hand{list-style:none;padding:0;margin:12px 0 0}
  .hand li{padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
  .hand a{color:var(--rail);font-weight:600}
  .hand span{color:var(--soft);font-size:12.5px;margin-left:6px}
  .count{color:var(--soft)}
  .note{color:var(--soft);font-size:13.5px;margin:10px 0 0}
  .empty{color:var(--soft);font-size:14px;padding:14px 0}
  .job{background:var(--wash);border-left:4px solid var(--mint);padding:16px 18px;margin-top:12px}
  .job.restricted{border-left-color:#D9A441;opacity:.75}
  .job.unclear{border-left-color:#9CC9BC}
  .top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
  h3{margin:0;font-size:1.08rem;letter-spacing:-.015em}
  .new{font-family:var(--mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;
       background:var(--mint);color:var(--rail);padding:2px 7px;border-radius:999px;vertical-align:2px}
  .meta{margin:3px 0 0;font-size:13px;color:var(--soft)}
  .meta a{color:inherit}
  .group{margin-top:20px;font-size:.95rem;color:var(--rail)}
  .rate-unknown,.portal-list{margin-top:20px}
  .rate-unknown>summary,.portal-list>summary{cursor:pointer;font-size:14px;color:var(--rail)}
  .portal-list li p{margin:3px 0;color:var(--soft);font-size:13px}
  .right{text-align:right;white-space:nowrap}
  .score{display:inline-block;font-family:var(--mono);font-weight:600;font-size:15px;color:var(--rail)}
  .elig{display:block;font-family:var(--mono);font-size:10px;letter-spacing:.08em;text-transform:uppercase;margin-top:4px;color:var(--soft)}
  .elig.worldwide{color:#1F7A60} .elig.restricted{color:var(--warn)}
  .salary{margin:8px 0 0;font-family:var(--mono);font-size:12px;color:#1F7A60}
  .kw{margin:10px 0 0;display:flex;flex-wrap:wrap;gap:5px}
  .kw span{font-family:var(--mono);font-size:10.5px;padding:2px 8px;border:1px solid #C9D8D3;color:var(--soft);background:#fff}
  .gaps{margin:8px 0 0;font-family:var(--mono);font-size:11.5px;color:var(--warn)}
  .why{margin:8px 0 0;font-size:12.5px;color:var(--soft)}
  .verdict{margin:10px 0 0;font-size:13px;color:var(--rail)}
  .pay{margin:3px 0 0;font-size:12px;color:var(--soft)}
  .pay.strong{color:#1F7A60}.pay.weak{color:var(--warn)}
  .tracker-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
  .actions{margin:12px 0 0;display:flex;gap:8px}
  .btn{font-family:var(--mono);font-size:12px;text-decoration:none;padding:7px 12px;background:var(--rail);color:#E4F0EC}
  .btn.ghost{background:transparent;color:var(--rail);border:1px solid var(--line)}
  .btn:hover{background:#134A40;color:#fff}
  .actions{flex-wrap:wrap}
  .marks{margin-left:auto;display:flex;gap:6px}
  .mark{font-family:var(--mono);font-size:11.5px;padding:6px 10px;background:#fff;color:var(--soft);
        border:1px solid var(--line);cursor:pointer}
  .mark:hover{color:var(--rail);border-color:var(--rail)}
  .mark:disabled{opacity:.5;cursor:wait}
  .job.gone{display:none}
  .hand li.restored{opacity:.5}
  .hand li .mark{margin-left:8px}
  #toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--rail);color:#E4F0EC;
         font-family:var(--mono);font-size:12.5px;padding:10px 14px;display:none;z-index:10;max-width:calc(100% - 32px)}
  #toast.show{display:block}
  #toast .mark{margin-left:8px;background:transparent;color:#E4F0EC;border-color:#5FCBA8}
  .pack{margin:12px 0 0;border-top:1px solid var(--line);padding-top:10px}
  .pack summary{font-family:var(--mono);font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--rail);cursor:pointer}
  .pack pre{white-space:pre-wrap;font-family:var(--mono);font-size:12px;line-height:1.5;background:#fff;
            border:1px solid var(--line);padding:12px;margin:10px 0 0;overflow-x:auto;color:var(--ink)}
  footer{max-width:1000px;margin:0 auto;padding:24px clamp(18px,4vw,48px) 60px;color:var(--soft);font-size:12.5px;border-top:1px solid var(--line)}
</style></head>
<body>
<header>
  <h1>Job scout</h1>
  <p>${istDateTime(Date.now())} &middot; ${stats.fetched} fetched &middot; ${stats.newCount} new &middot; ${stats.packs} prep packs written</p>
</header>
<nav class="tabs">${nav}</nav>
<main>
  ${warn}
  ${body.join('')}
</main>
<div id="toast" role="status" aria-live="polite"></div>
<script>
  // a tab jumps to its section; a folded section is opened on the way, so the
  // jump never lands on a closed heading. Without script the links still jump.
  function openTarget() {
    var el = location.hash && document.getElementById(location.hash.slice(1));
    if (el && el.tagName === 'DETAILS') el.open = true;
  }
  window.addEventListener('hashchange', openTarget);
  openTarget();

  // "Applied" / "Not interested": saved to /api/triage with the same key this
  // page was opened with, then every copy of the job (a pick also sits in a
  // full list) is hidden at once. Later runs leave it out entirely.
  (function () {
    var key = new URLSearchParams(location.search).get('k');
    var toast = document.getElementById('toast');
    var timer;
    var marks = new Map();
    var snapshots = new Map();
    var pending = new Set();
    var ready = !key;
    var labels = ${JSON.stringify(STATUS_LABELS)};
    var isDue = ${followUpDue.toString()};
    var dateFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata',
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    document.querySelectorAll('[data-job]').forEach(function (el) {
      var k = el.getAttribute('data-key');
      try { snapshots.set(k, JSON.parse(el.getAttribute('data-job'))); } catch (_) {}
      if (el.hasAttribute('data-mark')) {
        try { marks.set(k, JSON.parse(el.getAttribute('data-mark'))); } catch (_) {}
      }
    });
    function time(value) {
      var d = new Date(value);
      return Number.isNaN(d.getTime()) ? 'Unknown date' : dateFormat.format(d) + ' IST';
    }
    function webLink(url) {
      try { return ['http:', 'https:'].includes(new URL(url).protocol); }
      catch (_) { return false; }
    }
    function details(k, mark) {
      var split = k.indexOf('|');
      return mark.job || snapshots.get(k) || {
        company: split < 0 ? k : k.slice(0, split), title: split < 0 ? 'Role details unavailable' : k.slice(split + 1), url: '', source: ''
      };
    }
    function row(k, mark) {
      var job = details(k, mark);
      var li = document.createElement('li');
      li.setAttribute('data-key', k);
      li.setAttribute('data-job', JSON.stringify(job));
      var title = document.createElement(webLink(job.url) ? 'a' : 'strong');
      title.textContent = job.title;
      if (title.tagName === 'A') { title.href = job.url; title.target = '_blank'; title.rel = 'noopener'; }
      li.appendChild(title);
      var company = document.createElement('span');
      company.textContent = job.company + (job.source ? ' / ' + job.source : '');
      li.appendChild(company);
      var dates = document.createElement('p');
      dates.className = 'times';
      dates.textContent = labels[mark.status] + ' / ' + (mark.status === 'dismissed' ? 'Hidden ' + time(mark.at)
        : 'Applied ' + time(mark.appliedAt || mark.at))
        + (mark.followedUpAt ? ' / Followed up ' + time(mark.followedUpAt) : '')
        + (mark.updatedAt && mark.updatedAt !== (mark.appliedAt || mark.at) ? ' / Updated ' + time(mark.updatedAt) : '');
      li.appendChild(dates);
      var actions = document.createElement('div');
      actions.className = 'tracker-actions';
      var available = [];
      if (isDue(mark)) available.push(['followed-up', 'Followed up']);
      if (mark.status !== 'dismissed') available.push(['replied', 'Replied'], ['interview', 'Interview'], ['rejected', 'Rejected']);
      available.push(['undo', 'Undo']);
      available.forEach(function (pair) {
        var button = document.createElement('button');
        button.type = 'button'; button.className = 'mark'; button.textContent = pair[1];
        button.setAttribute('data-status', pair[0]);
        button.setAttribute('data-current', String(pair[0] === mark.status));
        button.disabled = pending.has(k) || pair[0] === mark.status;
        actions.appendChild(button);
      });
      li.appendChild(actions);
      return li;
    }
    function count(id, value) {
      document.querySelector('#' + id + ' .count').textContent = value;
      var tab = document.querySelector('.tabs a[href="#' + id + '"] b');
      if (tab) tab.textContent = value;
    }
    function renderTracker() {
      var history = document.getElementById('marked-list');
      var followup = document.getElementById('followup-list');
      history.replaceChildren(); followup.replaceChildren();
      Array.from(marks.entries()).sort(function (a, b) {
        return String(b[1].updatedAt || b[1].at).localeCompare(String(a[1].updatedAt || a[1].at));
      }).forEach(function (entry) {
        history.appendChild(row(entry[0], entry[1]));
        if (isDue(entry[1])) followup.appendChild(row(entry[0], entry[1]));
      });
      count('marked', marks.size); count('followup', followup.children.length);
      document.querySelectorAll('article[data-key]').forEach(function (a) {
        a.classList.toggle('gone', marks.has(a.getAttribute('data-key')));
      });
      document.querySelectorAll('.sec').forEach(function (section) {
        var cards = section.querySelectorAll('article.job');
        if (cards.length) count(section.id, section.querySelectorAll('article.job:not(.gone)').length);
      });
      document.querySelectorAll('[data-rate-group]').forEach(function (group) {
        group.querySelector('[data-rate-count]').textContent = group.querySelectorAll('article.job:not(.gone)').length;
      });
    }
    function refreshMarks() {
      return fetch('/api/triage', { headers: { authorization: 'Bearer ' + key } })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
          marks = new Map(Object.entries(data.result || {}).filter(function (entry) {
            return entry[1] && Object.hasOwn(labels, entry[1].status);
          }));
          renderTracker();
        });
    }
    function say(text, undoKey) {
      toast.textContent = text + ' ';
      if (undoKey) {
        var u = document.createElement('button');
        u.type = 'button'; u.className = 'mark'; u.textContent = 'Undo';
        u.setAttribute('data-status', 'undo'); u.setAttribute('data-undo-key', undoKey);
        toast.appendChild(u);
      }
      toast.className = 'show';
      clearTimeout(timer);
      timer = setTimeout(function () { toast.className = ''; }, 6000);
    }
    function busy(k, saving) {
      document.querySelectorAll('[data-key]').forEach(function (el) {
        if (el.getAttribute('data-key') !== k) return;
        el.querySelectorAll('button[data-status]').forEach(function (b) {
          b.disabled = saving || b.getAttribute('data-current') === 'true';
        });
      });
    }
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-status]');
      if (!b) return;
      var status = b.getAttribute('data-status');
      var holder = b.closest('[data-key]');
      var k = b.getAttribute('data-undo-key') || (holder && holder.getAttribute('data-key'));
      if (!k) return;
      if (!key) { say('Marking works on the hosted report, not a local copy.'); return; }
      if (!ready) { say('Loading your application tracker.'); return; }
      if (pending.has(k)) return;
      pending.add(k); busy(k, true);
      var job = details(k, marks.get(k) || {});
      fetch('/api/triage', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + key, 'content-type': 'text/plain' },
        body: JSON.stringify({ key: k, status: status, job: job })
      }).then(function (r) {
        if (!r.ok) return r.json().then(function (data) {
          var error = new Error(data.error || 'HTTP ' + r.status);
          error.conflict = r.status === 409;
          throw error;
        });
        return r.json();
      }).then(function (data) {
        if (data.mark) marks.set(k, data.mark);
        else marks.delete(k);
        renderTracker();
        if (status === 'undo') {
          say('Restored.');
        } else if (status === 'applied' || status === 'dismissed') {
          say(status === 'applied' ? 'Marked applied.' : 'Hidden.', k);
        } else say(status === 'followed-up' ? 'Follow-up recorded.' : 'Saved ' + labels[status].toLowerCase() + '.');
      }).catch(function (err) {
        say('Could not save (' + err.message + '). Try again.');
        if (err.conflict) return refreshMarks().catch(function () {});
      }).then(function () { pending.delete(k); busy(k, false); });
    });
    // The stored report can predate a tap. Refresh marks whenever it is opened
    // so application progress appears immediately, including on another device.
    if (key) refreshMarks()
      .then(function () {
        if (document.getElementById('followup-list').children.length) document.getElementById('followup').open = true;
      })
      .catch(function () { say('Could not refresh application history. Reload to try again.'); })
      .then(function () { ready = true; });
  })();
</script>
<footer>
  Sources: RemoteOK, Remotive, Himalayas, We Work Remotely, Jobicy, Working Nomads, Real Work From Anywhere, Hacker News Who is hiring,
  and company boards on Ashby, Greenhouse, Lever and SmartRecruiters. Times are IST.
  Eligibility is guessed from the wording of each posting and is sometimes wrong - always verify before applying.
  Nothing here is submitted automatically: every application stays yours to write and send.
</footer>
</body></html>`;
}
