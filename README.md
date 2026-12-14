# jobscout

Finds worldwide-remote engineering roles worth your evening, and prepares for them.

**It never applies for you.** It fetches, filters, scores and drafts. You read, you decide,
you write the personal part, you send. Applications that read as machine-made get binned, and
rightly so; the point here is to stop wasting nights on roles that were never open to you.

## How it runs

Every morning, with no laptop involved:

```
08:00 IST   GitHub Actions
              fetch ~1,000 postings, score them, write prep packs, render the report
              -> store it via jobscout-alpha.vercel.app/api/store
              -> push a notification to your ntfy topic
anytime     tap the notification -> /r?k=<REPORT_KEY> -> the report, packs inside
```

GitHub does the work, Vercel holds and shows the result, ntfy tells you. You get a
notification only when something new crossed the threshold, so silence means nothing worth
your time that day.

The run is started by **Vercel's cron**, not GitHub's. GitHub's scheduler is best-effort and
has started this run seven hours late; Vercel's fires within the hour (07:30-08:30 IST) and
calls `api/kick.js`, which asks GitHub to run the workflow - the same as pressing the button.
GitHub's own schedule stays on at 09:43 IST as a backup; if the main run already happened,
the backup finds nothing new and sends nothing.

To run it now instead of waiting: Actions tab -> **scout** -> **Run workflow**.

## What it does

1. **Collects** from RemoteOK, Remotive, Himalayas, We Work Remotely, Jobicy, Working Nomads,
   Real Work From Anywhere and Hacker News' monthly "Who is hiring?" thread, plus the company boards listed in `companies.json` (Ashby,
   Greenhouse, Lever and SmartRecruiters). All public
   endpoints, no logins. Source failures and partial results appear at the top of the report. Any
   board over 150 postings is capped at its newest 150 so one staffing agency cannot drown the
   rest. Himalayas is searched for engineering roles open to India rather than read as a
   feed, since its feed's newest 200 cover about a day; Remotive's free API gives only its
   newest 15. Himalayas requests are paced at 1.5 seconds and honor `Retry-After` on a 429,
   with two retries for the entire read. Completed pages survive a later failure. Successful
   reads are cached in Redis for 24 hours, with expired jobs removed, so backup runs reuse them.
2. **De-duplicates** on company plus title, preferring the company's own board over an
   aggregator's copy.
3. **Judges eligibility**, the thing that matters most from India. Most "remote" jobs are
   remote-within-one-country, so each posting is bucketed:
   - `worldwide` - says anywhere or global, or names India or Asia
   - `india` - located in India (its own tab in the report)
   - `friendly` - a bare "Asia", or a location of just "Remote" with a region in the description
   - a required language other than English or Hindi ("fluent German", "native Japanese",
     "Mandarin is a must"; not "German is a plus") makes any job `restricted`, and so does
     "anywhere in China" or any other "anywhere in <somewhere>" short of the world
   - a location that names any other place (London, Munich, France, "CET +/- 3h", EMEA) is
     `restricted`: such a role hires there, whatever its description says. APAC or Asia among
     the places counts as worldwide, since it takes in India
   - `unclear` - nothing stated; worth a check
   - `restricted` - US-only, hybrid, onsite, visa or clearance wording. Scored down hard
     but still listed, because occasionally a company flexes for the right person.
4. **Scores** the fit: engineering title, seniority, your stack, the differentiators that set
   you apart (LLM and agent work, Airflow, Databricks), minus the gaps. A gap in the title
   (say "Java Engineer") costs far more than the same word buried in a requirements list.
5. **Finds the direct link**: for promising roles it looks the company up on Ashby, Greenhouse
   and Lever, so you can apply on their own board. A company found this way is fetched
   natively from then on.
6. **Reads the application form** of each promising role on Greenhouse, Ashby or Lever. A
   "Remote" job whose form asks "Are you authorized to work in the United States?" hires
   only in the US, so it is skipped outright, not just scored down. A question put only to
   US applicants, next to one for everyone else (DuckDuckGo does this), does not count.
7. **Writes a prep pack** for anything scoring 60+: why you fit, which projects to lead with,
   what to be honest about, ATS keywords you lack, drafted answers, and a letter. The answers
   are for the questions the job's own form asks ("What interests you about working at
   Ready?", "What stack are you most experienced with?"), or the usual four when the form
   cannot be read: why us, a project you're proud of, a tough call, your best work. They are
   templates, not AI: stitched from `stories` in `profile.json`, which hold only true facts
   from your resume, and from what the posting says about the company. Personal fields
   (name, salary, visa, links) are left for you. Edit the stories to change every draft.
8. **Shortlists the day**: the top 15 picks found since yesterday, best first and at most two
   per company, plus a top 5 for India-based roles (`picks` in `profile.json`). Every full
   list is folded under them, and the notification lists the same picks. Each job has an
   **Application form** button that opens the form itself, not the job description.

## Tuning

Everything lives in `profile.json`; push a change and the next run uses it.

- `titles.wanted` / `titles.reject` - what counts as your kind of role
- `skills.core` / `skills.differentiators` / `skills.gaps` - keywords and weights
- `eligibility.great` / `good` / `bad` / `notMine` - phrases that decide the geography bucket
- `eligibility.formBlocks` - application-form wording that means US-only (skips the job)
- `eligibility.languages` - languages that, when required, rule a job out
- `excludeCompanies` - companies never to show, by name (case and punctuation ignored)
- `pay.targetUSD` - a stated USD salary reaching this adds to the score. Stated pay is read
  from the posting text too ("$150,000", "$150k")
- WeWorkRemotely and company boards drop a listing when it closes, so their old dates are
  not penalised: a role kept open for months is still open
- `projects` - the lead paragraph and trigger words for each of your projects
- `resumeKeywords` - what your resume already says, used to spot missing ATS keywords
- `thresholds` - when a pack is written, and the strong / worth-a-look cutoffs

## Freelance and part-time work

The **Freelance & part-time** report tab looks for remote side work open worldwide, in
India or in a bare Asia location. `freelance` in `profile.json` sets the hourly USD target (50, before platform fees),
maximum stated weekly hours (20), minimum fit score (55), five daily picks and portal links.
Himalayas adds dedicated India searches for Part Time and Contractor engineering roles;
existing feeds and company boards also contribute when they carry enough evidence.

An explicit part-time or freelance role qualifies; a generic contract needs stated weekly
hours within the limit. Full-time, office/hybrid and unconfirmed geography stay out of this
tab. Jobs with a USD hourly range reaching the target appear first, with both rate figures
shown. Jobs without a clear USD hourly rate are folded under **Rate to confirm**. Fixed
project budgets, monthly pay and annual salaries are never converted into hourly offers.
Applied and Not interested work here too. Fresh qualifying jobs join the daily pick pool.

The folded portal list is for accounts you set up yourself. It does not add private portal
listings to the automatic job count. Checked on 16 November 2026:

| Portal | Why use it | Main constraint |
|---|---|---|
| [Braintrust](https://www.usebraintrust.com/for-talent) | Senior contracts, no talent platform fee; India payments supported | Profile, identity and skills screening; filter the [5-40 hours/week commitments](https://support.usebraintrust.com/hc/en-us/articles/14302783527447-Guide-Getting-a-Job-on-Braintrust) |
| [Arc](https://arc.dev/talent) | Screened developer matching, free for talent | Typical freelance work is 20-40 hours/week; choose part-time |
| [Upwork](https://www.upwork.com/pricing/freelancer) | Flexible hourly projects and agreed weekly limits | 0-15% contract fee and proposal Connects; automated search needs an approved OAuth API account |
| [Contra](https://contra.com/pricing) | Portfolio-led projects, no commission | Payment/FX costs and limited job access on the free plan |
| [Toptal](https://www.toptal.com/freelance-jobs/faq) | Senior network, hourly or 20-hour/week part-time work | Extensive screening before access to the full network |

All five support talent in India; individual clients can still restrict location and
availability. No portal guarantees a $50/hour offer. The `portals` array can be edited to
change the links and notes without changing code.

## Companies to watch

The report's **Additional job portals** section links Crossover, Borderly and OpenToMe.
Crossover is a manual full-time search with an explicit monitoring notice; its public CMS
includes closed roles, so CMS status alone is not imported as proof of an opening. Borderly
is manual because its [terms](https://borderlyglobal.com/terms/) require permission for bulk copying.

OpenToMe's public feed is used to discover original Ashby, Greenhouse and Lever boards for
India-relevant engineering titles. Up to five new boards are checked per run, stopping
discovery when 200 boards are already watched. Discovered boards are saved privately and
their own postings go through the existing scoring, form checks and application marks.
Already watched or paused boards are excluded from discovery. Zero new boards is normal.
Manual portals contribute no jobs to the fetched count. Links and notes live in `profile.portals`.

`companies.json` lists companies whose own boards are fetched on every run. To add one, add
`{ "name": "Acme" }`; the run looks its board up on Ashby, Greenhouse and Lever. When the
lookup lands on the wrong company, or the board is elsewhere, give it explicitly as
`"board": "ats:token"` - `ats` is `ashby`, `greenhouse`, `lever`, `lever-eu` or
`smartrecruiters`, and the token is the slug in the board URL (`jobs.ashbyhq.com/ready` ->
`ashby:ready`). A company with no readable board can carry `"careers": "<url>"`; the report
lists it under **Check by hand**. To see what each entry resolves to and how many jobs it has:

```bash
node src/companies.ts
```

The file is public, like the rest of the repo.

An entry can have both `board` and `careers`: its board is fetched normally and its official
careers page is the fallback if the board goes away. A board returning HTTP 404 or 410 moves
to **Check by hand**, with a retry date in IST. Its identity is retained in private storage,
and it is checked again after seven days. A recovered board resumes automatically. Temporary
errors such as 429 and 503 remain in the report's warning band and are checked on the next run.
Cached and source-provided application links to a paused board are not offered. Aggregator
postings whose application URL is on that board are left out until it recovers.
For missing Greenhouse boards, a bounded recovery check looks for an Ashby board with the
same slug, matching organisation name and matching official website domain. The new public
board must read successfully before it replaces the old address. Directory links can also
identify a provider change. Verified replacements and retired addresses stay in private
storage; job eligibility is still assessed from the new employer postings.

## The report

Each job shows an **APPLY**, **MAYBE** or **SKIP** verdict and an annual USD pay assessment
against `pay.targetUSD`. Ambiguous currency or hourly/monthly pay leave annual USD pay unclear. Pay ranges use
their upper figure. Prep packs include a three-to-four-line CV summary and a hiring-manager
message under 400 characters. **Find hiring manager** opens LinkedIn's people search.

Every job has **Applied** and **Not interested** buttons. A tap hides it at once and saves the
mark, so it never appears again: not in the picks, the lists, the prep packs or the morning
notification, and not when another job site lists the same role (marks match on company and
title). Marks save the company, title, source and link, so **Applied & hidden** keeps the
record after a posting closes. Older marks are filled in when their posting is fetched again.
Older closed postings retain the company and title from the saved key.

**Follow up** shows applications awaiting a reply for seven days. After sending one follow-up,
use **Followed up** to clear the reminder. **Replied**, **Interview** and **Rejected** update the
application's progress. **Undo** restores the listing. Dates use IST. The buttons
work on the hosted report; the report link's key may add or remove marks and nothing else.

A tab bar at the top jumps to each section. Sections fold open and shut; the
wrong-geography list and the check-by-hand list start folded. **Based in India** holds roles
located in India (remote, hybrid or office), with its own bar, `thresholds.india` in
`profile.json`; cities and states that count are in `eligibility.indiaPlaces`. A role open in
several countries, India among them, stays in the main lists as a worldwide role. Every time is IST. Each job shows when it was posted (a date: several sources send
only a day) and when this tool first found it (date and time).

## Setup

| Where | Name | What it is |
|---|---|---|
| Vercel - Storage | - | Upstash for Redis, connected to the project. It sets its own credentials, which nothing else ever needs |
| Vercel - Env vars | `REPORT_KEY` | A long random string. Opens the report |
| Vercel - Env vars | `PUBLISH_KEY` | A different long random string. Allows writing |
| Vercel - Env vars | `CRON_SECRET` | A random string. Vercel sends it with each cron call so only its cron can start a run |
| Vercel - Env vars | `GH_DISPATCH_TOKEN` | A fine-grained GitHub token for this repo only, with Actions: Read and write |
| GitHub - Actions secrets | `JOBSCOUT_SITE` | `https://jobscout-alpha.vercel.app` |
| GitHub - Actions secrets | `PUBLISH_KEY` | The same value as on Vercel - the handshake between the two |
| GitHub - Actions secrets | `NTFY_TOPIC` | Your ntfy topic |
| GitHub - Actions secrets | `JOBSCOUT_REPORT_URL` | `https://jobscout-alpha.vercel.app/r?k=<REPORT_KEY>` |
| GitHub - Actions secrets | `HIMALAYAS_API_KEY` | Optional free key from Himalayas for a separate, higher request allowance |

Redeploy on Vercel after changing its env vars; they only apply to new deployments. A run
with a required GitHub secret missing fails straight away and names it. Create an optional
Himalayas key at [its developer signup](https://himalayas.app/signup/developer), then save it
as `HIMALAYAS_API_KEY` in GitHub Actions secrets.

**ntfy**: subscribe to your topic in the app. Anyone who knows an ntfy.sh topic can read it,
so make it random - it is effectively a password.

## Privacy

The repo is public, so nothing it generates goes into git. The job list, scores and prep
packs live in Redis, the report needs its key, and the page is `noindex`. Actions logs on a
public repo are public too, so a cloud run prints counts only - never a company, a score or a
link. Two keys rather than one because the report key travels in every notification and ends
up in browser history: whoever can read the report must not be able to replace it.

## Tests and deployment checks

Run `npm test` with Node 24. GitHub Actions runs the complete suite on every push
and pull request; it can also be started manually from the CI workflow. Tests use
fixtures and a temporary fake Vercel/Redis server, without production secrets or
phone notifications. The cloud test clones the checkout into a temporary directory
and verifies report storage, retries, discovery and application tracking.

Vercel runs the same `npm test` command during its build. A failing test blocks
that deployment and leaves the previous production deployment serving traffic.
GitHub CI and Vercel run independently; Vercel enforces its own test gate rather
than waiting for the GitHub check. No additional secrets are required. The daily
scout workflow remains separate from these checks.

## Running it on a laptop

Optional - nothing needs to run locally. But it is handy for trying a `profile.json` change:

```bash
node src/index.ts              # fetch and score; report in out/, prep packs in drafts/
node src/index.ts --no-fetch   # rebuild from the last fetch, instantly
node src/index.ts --open       # either of the above, then open the report
```

No dependencies and no build step: Node 24 runs the TypeScript directly. Locally, existing
packs in `drafts/` are never overwritten, so edits are safe. Put `{ "ntfyTopic": "..." }` in
`secrets.json` (gitignored) to get a notification from a local run too.
