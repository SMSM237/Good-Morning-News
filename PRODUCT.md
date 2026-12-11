# Personal Briefing

<!-- impeccable:product-schema 1 -->

## Platform
web — installable, mobile-first PWA.

## Stack and status
Next.js16.3 / React19.2 / TypeScript, existing Vercel and Supabase projects and PWA identity. Independent `briefing-worker/` uses public RSS and local gpt-oss-20b for relevance/category/duplicate judgment only. No mandatory MCP, cloud AI, Codex quota or paid API fallback. See the current operational ledger for actual activation/deployment status; code/build completion alone is not a scheduled-run result.

## Users and purpose
Personal Korean daily briefing, mostly read on6-inch phones. Initial pane News; visual order Shopping | News | Automotive. Finger swipe right fromNews opensShopping, left opensAutomotive; visible tabs provide accessible alternatives.

## Content contract
- News:8 collected categories ×10 target articles; selected3 first, all8 browsable in horizontal pages. Existing selection key preserved. Uniform publisher-provided titles, publisher/date/source link/bookmark; no summary or rewritten title. Original text opens publisher site, never republished in full.
- Automotive: domestic-first plus major international newcars/EVcharging/policy/recalls/motorsport/events/industry, publisher-provided titles and source links without summaries. No displayed count cap; work budget remains bounded. Search is not exhaustive.
- Shopping: exploratory keyword links to Naver Shopping, not product inventory or claims of current price/popularity. No LLM summaries. Age and gender explicit required inputs and3–5 interests, local device preference only.
- Latest feeds replace date archive navigation. Device-local URL-only bookmarks survive feed refresh; typed filters, removal undo, validated merge import/export and protected multi-tab writes. No cross-device sync promised. Clearing site data can erase local records.
- Legacy dated URLs redirect safely to latest without the removed yellow archive notice. Existing server data and summaries remain compatible; no implicit bulk deletion in redesign.

## Security and delivery
Known-link access without login; noindex/nofollow/noarchive is not access control. Supabase RLS + explicit SELECT grants, token-protected publishing; private tokens never client-visible. Existing PWA identity/icons/subscriptions remain. Notification opt-in is explicit; one date-idempotent PWA push only after valid publication. No Kakao link delivery. Test pushes forbidden unless separately requested.

## Independent automation
05:50 preparation, absolute06:40 heavy-work/06:50 publication cutoffs, independent07:00 notification, bounded15-minute recovery cadence from07:15 untilnoon. Max45-minute preparation/10-minute recovery slice and90-minute daily AI budget including model start. SQLite checkpoints preserve completed judgments; validated partial news/auto are publishable and empty failures never erase last valid data. One daily notice per eligible device across ready/delay, atomic claims and bounded retries; unknown send outcomes are not blindly repeated. PC must be on, signed in and connected; screen lock is allowed, sign-out/offline cannot guarantee timing. Replacement retains no active legacy fallback and stores no Windows password.

## Design and acceptance
User locked light modern-tech B on2026-09-07, with exact intro-v2 coachmark and uniform row typography. Wanted Sans400/600/700 self-hosted.320CSS px throughdesktop, device scale80–120% in1% steps with100% atcenter,44px controls, keyboard/reducedmotion and safeareas. Stage-level design and functional QC, then controlled release. See DESIGN.md and briefing-worker/README.md.
