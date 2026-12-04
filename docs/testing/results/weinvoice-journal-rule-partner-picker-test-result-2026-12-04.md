# WeInvoice Journal Rule — Searchable Partner Picker — Test Result

**Date:** 2026-12-04
**Type:** TEST RESULT
**Status:** PASS (automated) — UI not run in a browser
**Repository:** wecms-web (`we-scraping-web`)
**Related Record:** [weinvoice-journal-rule-partner-picker-2026-12-04](../../issues/weinvoice-journal-rule-partner-picker-2026-12-04.md)

## Scope

`components/tax/PartnerPicker.tsx` (ported from UI Spec v1.2) used for the Đối tác field of the auto-journal rule dialog
(`JournalPage.tsx` › `RuleModal`), plus locale key `jn.partner_empty`.

## Environment

LOCAL (Windows, Node, Vitest 2.1.9 + jsdom). No SIT/UAT.

## Code / Build Under Test

Branch: `scraping-data` · Base commit: `0ac320b` · Commit: NOT COMMITTED (working tree; other unrelated uncommitted
changes exist in the tree and are not part of this change).

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/tax` | PASS | 3 files, 15 tests (new `PartnerPicker.test.tsx` 8/8) |
| `npx vitest run` (full suite) | PASS | 43 files, 338 tests, 0 failed |
| `npx eslint components/tax/PartnerPicker.tsx components/tax/PartnerPicker.test.tsx components/tax/JournalPage.tsx` | PASS | exit 0, no output |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside `.next/`; 44 errors all in stale `.next/types/validator.ts` (old WeCMS routes from an earlier build — pre-existing, not from this change) |
| `node scripts/check-doc-links.mjs` | PASS (in-repo) | in-repo broken 0, unsafe 0; out-of-repo broken 2 = `CLAUDE.md:1637/1712` → `../CLAUDE.md` (pre-existing) |

## Regression Tests

Did a regression test cover the original defect? **YES**
- Test file: `components/tax/PartnerPicker.test.tsx`
- Test cases: "filters by name without accents and case" (search by name, the reported As-Is gap);
  "Enter with no match does not emit free text" (free text was stored as `partnerTaxId` before);
  "Enter picks the first match and emits only a real tax ID"; "clear button and the any-partner row reset to ''".
- The old field was a native `<datalist>`; these tests cannot run against it (no search box), so "fails before" is by
  construction rather than by re-running old code.

## Test Scenarios

| Scenario | Expected | Actual | Result |
|---|---|---|---|
| Open picker | search box + "— Tất cả đối tác —" + all partners | as expected (jsdom) | PASS |
| Search `0302` | only 0302035520 | as expected | PASS |
| Search `anh duong`, `VIEN THONG` | Ánh Dương; Viettel | as expected | PASS |
| No match | "Không có đối tác phù hợp" | as expected | PASS |
| Saved tax ID not in list | still shown | as expected | PASS |

## UI Verification

NOT RUN — the dev server needs the backend login (`NEXT_PUBLIC_API_BASE_URL`); not started in this session. Check on SIT:
scenario 39 of [test-scenarios.md](../../features/weinvoice/test-scenarios.md).

## Database Verification

NOT APPLICABLE — no API or DB change.

## Existing Failures

None in the test suite. tsc `.next/types` noise and the 2 out-of-repo doc links are pre-existing (above).

## New Failures

None.

## Final Result

PASS (automated). Browser check NOT RUN.

## Recommendation

READY FOR MANUAL COMMIT — then verify scenario 39 on SIT.
