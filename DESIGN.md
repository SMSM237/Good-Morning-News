# Design System — Personal Briefing B

Design locked by user2026-09-07. Mode: Read, with Operate settings/bookmarks. This replaces the former dark Factory Records world, not a minor refinement.

## Visual authority
Approved B composition and B-news-intro-v2 popup screenshot. Latest user explicitly accepts occupied space above Today heading; the earlier no-title-shift objection is superseded. All article rows share exactly the same title and summary sizes, including the first row. No lead-story oversized headline.

## Hierarchy and palette
Cool near-white surface, white coachmark, navy body/headline, restrained electric-blue selection and thin cool-gray rules. Retain existing N brand asset and installed PWA icons. Compact Today title/date; no huge date or archive selector. Flat underlined navigation and continuous article rows, not a dark timeline or dashboard.

## Type and layout
Self-hosted Wanted Sans Regular400, SemiBold600, Bold700. Use one title token and one summary token for every article. Long Korean copy wraps without clipping or horizontal page scroll at320/360/390/412/430CSS px and text enlargement. Equal-width three-category news selector, wrap long labels if necessary. Body content stays readable atdesktop widths.

## Exact coachmark
Non-modal white panel, blue1px border, centered upward pointer, soft downward shadow, closeX upperright. Two equal columns separated by a fine verticalrule: blue finger-gesture icons and exact labels '오른쪽으로 밀면 쇼핑' / '왼쪽으로 밀면 자동차'. Lower-right '다시 보지 않기'. No backdrop or focus trap; no permanent hint row. Occupies space above '오늘의 뉴스' as approved. Approximately8seconds first localcontext; pause interaction; local shown/suppressed flags survive ordinary deployments; settings replay does not erase suppression.

## Reading, gestures and saving
News initial, physical order Shopping|News|Automotive. Horizontal gestures switch adjacentpane and suppress resulting sourceclick; preserve vertical scroll and eachpane position, respect nativeedge gestures and form/button interaction. Tabs alwaysavailable. Article title+summary nativeanchor with separate sibling bookmark button. Every source URL validated HTTP(S); no fullarticlecopy.

## Device settings and bookmarks
Mobile bottomsheet/desktopdialog, explicit Save, dirty-close confirmation, exactly3news choices and required shoppingprofile3–5interests. Shopping setup must not block news reading. Bookmarks snapshot title/summary/source/category/type/savedtime, removeundo, pertypefilter, bounded validated importpreview andmerge/export; do not silently overwrite saveditems on invalidinput or storagefailure. Settings via logo and gear, bookmark via headericon; all iconbuttons have Korean accessible names.

## States and accessibility
Actual loading/empty/partial/error/stale states and dates; no fabricated success/counts. News and automotive concise source-supported summaries; shopping keyword provenance clear, no prices/productphotos/popularityclaims.44px minimumtargets, visiblefocus, semantic labels/headings, reducedmotion, readable contrast and safearea padding. Notification remains optional explicitgesture, existingPWA identitypreserved.

## Review gate
Design stage approved. Functional quality and renderedmatch are verified only in the consolidated build-end QC, with one batched correction round and confirmation; do not claim screenshots/mocks prove runtime behavior. No automatic productiondeployment or push tests.
