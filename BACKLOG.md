# OpenHeatLoss — Backlog & Development Notes

Last updated: 2026-11-22 (design options, export, sharing, multi-user, revisions, survey and calculation roadmap entries added; B27 closed; 2026-11-18 security handover and migration 029 merged — see Session log 2026-11-22; previous: 2026-11-11 B27 minimum modulation temperature fix running on local dev, awaiting deploy; reference project re-baselined to 5.17 kW; SCOP W/K follow-up added)

---

## Bug tracker

### Active
(none)

### Closed (November 2026)
- B27 — Minimum modulation temperature inconsistent with the typical load —
  resolved, DEPLOYED (confirmed 2026-11-22; fix written 2026-11-11). Reported
  by a user by email with a Summary screenshot: typical load at Te,ref
  (9.9 °C) 2.33 kW, heat pump minimum modulation 1.85 kW, yet "minimum
  modulation will be reached at approximately 7.7 °C" with the amber
  short-cycling warning. Impossible: 1.85 kW is below the load at 9.9 °C, so
  minimum modulation must be reached ABOVE 9.9 °C.
  Cause: the modulation temperature was still the original W/K method
  (T = Ti_avg − P_min / HLC, a straight line through zero load at the
  unweighted mean room temperature). The CIBSE 2026 typical-load check was
  added later beside it and the two were never reconciled. The W/K line
  assumes every watt scales with (Ti − Te); the CIBSE typical load correctly
  keeps load that does not (slab floors at Te,ref in both columns, fixed
  customDeltaT boundaries, per-room Ti). Old formula reproduces 7.7 °C
  exactly with Ti 20 / Te,design −4.5 (or 21 / −5.5); the corrected figure
  is about 14.5–15.3 °C for any plausible design temperature, so the warning
  should not have shown. The same formula was duplicated inline in
  Summary.jsx and buildHeatLossPayload.js, so the PDF report was wrong too.
  Fix: new calculateMinModulationTemp() in client/src/utils/calculations.js,
  the single source for screen and PDF. EN 12831 path draws the line
  through the two calculated points (Te,design, Q_generator) and
  (Te,ref, Q_typical):
    T_min = Te,ref + (Q_typical − P_min) × (Te,ref − Te,design)
                     / (Q_generator − Q_typical)
  Legacy (non-EN 12831) projects keep the W/K formula, as they have no
  typical load. Returns null if P_min is 0, Q_generator ≤ Q_typical or
  Te,ref ≤ Te,design. Summary.jsx's backwards comment ("Te_minMod > Te,ref is
  the risk") removed; the UI logic was already right (below Te,ref = cycles
  through most of the season). calculations.js header now points to the
  function. Tested in Node against the screenshot figures and edge cases;
  running on local dev against the reference project (9.9 °C, amber —
  correct, as 2.2 kW minimum > 2.06 kW typical load).
  Note: on the reference project the old and new formulas differ by only
  ~0.1 °C, so it cannot detect this bug. Keep a test case with slab floors
  or fixed-ΔT boundaries (like the reporting user's project) for B27
  regression checks.
  Deploy checklist (written before deploy; status of the open items not
  recorded — tick off or move to Priority 1):
  - Check the server-side heat loss PDF template: it receives only
    minModulationTemp; if it has its own wording or threshold logic, make it
    match the screen.
  - ~~Record the reference project's modulation figure in SMOKE_TEST.md~~ —
    done 2026-11-11 (9.9 °C, amber; section 2 and 7).
  - Add calculateMinModulationTemp() to CALCULATIONS.md (load types section)
    — finding the formula took a grep this time.
  - Reply to the reporting user once deployed.
  BUG CLASS: a method added beside an older one for the same quantity
  without reconciling them, plus the formula duplicated inline in two files.
  Signal: two figures on one panel that contradict each other. When a new
  standard method arrives, find every existing calculation of the same
  quantity and retire or route it through one function.
- Cross-account ownership fixes (security session 2026-11-18) — resolved.
  Full detail in the Project handover note
  claude/handover_security_ownership_2026-11-18.md.
  Part 1 (server.js / database.js), deployed 2026-11-18; orphan-project check
  returned no rows:
  - Radiator specs PUT/DELETE: checks only ran when the caller type matched
    the spec scope, so anonymous callers could edit/delete any company's
    specs by id and registered callers any anonymous session's specs. The
    shared library was NOT exposed (migration 005 renamed 'library' →
    'global' and the old code blocked 'global'). Now ownsRadiatorSpec(spec,
    req): deny by default; company → own company only; anonymous → own
    session only; global/library → nobody.
  - POST /api/projects now requireAuth; body clientId / installationAddressId
    must belong to the caller's company (any clientId was accepted and the
    other company's client details returned; anonymous calls created
    ownerless projects and could set companyId).
  - POST /api/projects/:id/addresses/link: address must belong to the
    caller's company. POST /api/clients/:clientId/addresses: client must
    belong to the caller's company.
  - GET /api/projects/:id/u-values: ownership check added (closes the gap
    previously tracked in SECURITY.md).
  - getCompleteProject: anonymous callers need a matching session token
    (projects with no company and no token were readable by any anonymous
    visitor).
  Part 2 (pdf-routes.js, routes/radiatorSchedule.js), deployed with
  migration 029 (confirmed 2026-11-22):
  - PDF temp file names were ${prefix}_${Date.now()}: two requests in the
    same millisecond shared files (one user could receive another's PDF).
    Now crypto.randomUUID().
  - Content-Disposition built from customer names threw ERR_INVALID_CHAR for
    non-Latin-1 names (e.g. Łukasz), failing the customer pack after every PDF
    was generated; quotes/semicolons also broke it. Now ASCII fallback +
    RFC 5987 filename*.
  - Python generators killed after 60 s.
  - radiatorSchedule: body radiatorSpecId must be a spec the caller can see
    (global/library, own company, own anonymous session) — another company's
    private spec could be referenced (details leaked via materials import;
    ON DELETE CASCADE let that company's delete remove the row). 500s no
    longer return raw error.message.
  - Finding: PDF routes require auth and render the posted JSON; the only DB
    read is the caller's own company. SECURITY.md's "verified via project
    ownership" wording is inaccurate — see Priority 3, "Update SECURITY.md".
  - Not changed: all PDF routes are requireAuth, so anonymous users cannot
    export (assumed intentional).
- Radiator and construction seed data corrections — migration 029,
  deployed (confirmed 2026-11-22). Automated check: each row's W/m against
  its (type, height) group median; monotonic by length; duplicates; W/m
  rising with height. Simon confirmed all four anomalies are the
  manufacturers' published (typo) figures.
  Policy: correct an OVERSTATED output downward; keep UNDERSTATED outputs as
  published (conservative, matches the datasheet an assessor checks), with a
  note.
  - Stelrad Classic Compact K1 600×2000: published 2234 W (= the 700×2000
    figure, and > 600×2200 at 2156 W) → corrected to 1960 W (980 W/m ×
    2.0 m). Existing designs using it show 274 W less per radiator — see
    Priority 1, "Re-check projects using Stelrad K1 600×2000".
  - Kept as published, notes added: Stelrad K1 450×2200 = 1603 W (series
    ≈ 1663); K-Rad Type 11 300×800 = 366 W (≈ 418); K-Rad Type 22 900×400 =
    908 W (≈ 980). Stelrad K3: clean.
  - construction_library: duplicate Welsh band M as-built exposed floor row
    (0.18 alongside the correct 0.15) deleted; seed JSON fixed. No FK
    references construction_library rows. CWI "assumed as built" U rising
    H 0.35 → I 0.45 is RdSAP's own rule, not an error.
  - Only scope='global' rows changed; company copies of the spec untouched.
    Corrected seed files: stelrad_classic_compact.json, k_rad_kompact.json,
    construction_library.json.
  BUG CLASS: published reference data trusted row by row. Check seeded
  datasets against their own series (monotonic, per-metre medians) on import.

### Closed (June 2026 security session)
- B22 — Unauthenticated access to project data via GET /api/projects/:id —
  resolved. An anonymous session (anon_token cookie present, no auth_token)
  could fetch any registered project by guessing its ID. Fixed in
  getCompleteProject (database.js): anonymous sessions (companyId === null)
  are now blocked from accessing any project with company_id set. Closes
  both the unauthenticated access case and the post-logout exposure (anon_token
  cookie persists after logout but must not grant access to registered data).
- B23 — Address routes missing ownership checks — resolved. Three routes had
  no ownership verification: POST /api/projects/:projectId/addresses, PUT
  /api/addresses/:id, POST /api/projects/:projectId/addresses/link. Fixed in
  server.js using the existing ownsProject pattern. New getProjectForAddress
  helper added to database.js (joins project_addresses → projects). GDPR
  obligation: customer addresses are personal data; these routes are now
  correctly gated. GET /api/projects/:projectId/u-values remains an open
  low-risk gap (tracked in SECURITY.md — U-values are not personal data).
- B24 — React Strict Mode double-invoking boot sequence in development —
  resolved. Strict Mode runs useEffect twice on mount in dev builds. The boot
  sequence called POST /api/anonymous/project on both invocations, creating
  two projects with the same session_token 8ms apart. On registration,
  claimForUser claimed both; the lookup returned the empty duplicate rather
  than the project with the user's work. Fixed with a useRef guard (bootedRef)
  in App.jsx that short-circuits the second invocation. Production unaffected
  (Strict Mode is stripped from production builds). Pre-existing latent bug
  made visible by closer DB inspection during security testing — real users
  on the live site were never affected.

### Closed
- B1/T1 — Auth scoping and company_id hardcoding — resolved
- B2 — Anonymous → registered flow — verified working
- B3 — SQLite → PostgreSQL migration — resolved
- B4–B11 — Various auth, ventilation, UI bugs — resolved
- B12/B13 — MVHR ventilation warning — resolved. MVHR correctly suppresses
  the warning under the CIBSE reduced method. The 0.5 ACH verification against
  MVHR supply/extract rate is part of the full EN 12831-1 method only (parked).
  This is intentional — not a gap.
- B14 — Index circuit toggle not re-selectable — resolved. Snake_case field
  shadowing camelCase in normalisePipeSectionBody. Fixed in PipeSizing.jsx by
  explicitly setting include_in_index_circuit: undefined before toggle.
- B15 — Pipe section heat load/flow rate stale after save — resolved. Two
  causes: (1) normalisePipeSectionBody snake_case priority meant stale DB values
  overwrote new values — fixed by adding flow_rate and heat_load to explicit
  overrides in PipeSectionEditor calculateAndSave; (2) useWholeProperty sections
  were reading stale state rather than deriving live from project — fixed by
  adding effectiveHeatLoad/effectiveFlowRate derived constants in PipeSectionEditor.
- B16 — Pipe section staleness not clearing after save — resolved. Missing key
  prop on PipeSectionEditor caused React to reuse component instance, so useState
  initialiser never re-ran. Fixed with key={editingSection?.id ?? 'new'} in
  PipeSizing.jsx. Also fixed room-connected sections seeding stale stored
  heat_load on open — now recalculated from connected rooms in useState initialiser.
- B17 — Exposed envelope area incorrect after element delete — resolved.
  deleteElement in App.jsx now recalculates and saves exposedEnvelopeM2 after
  deletion if the deleted element was part of the envelope.
- B18 — Exposed envelope subtracting windows/doors — resolved. CIBSE DHDG 2026
  section 2.5.4.2 requires gross element area (no subtraction). Fixed in
  App.jsx updateElement envelope recalculation. DB fix applied: 91 rooms
  corrected across all user projects via direct SQL update.
- B19 — Exposed envelope not updating on element type change — resolved.
  field === 'elementType' added to envelope recalculation trigger conditions
  in App.jsx updateElement.
- B20 — construction_library.json missing windows and doors data — resolved.
- B21 — Radiator design output column missing connection factor — resolved.
  calculateOutputAtMWAT(effDt50, mwat) in rowCalcs (RoomRadiatorSchedule) and
  checkRoomSufficiency was returning raw thermal output without multiplying by
  the room connection type factor (BOE×0.96, TBSE×1.00, TBOE×1.05). Required
  ΔT50 target was correctly dividing by the factor, but delivered output was not
  derated, causing isSufficient to return true when the room was actually ~4%
  short (BOE case). Fixed in RadiatorSizing.jsx: connectionFactor applied to
  designOutput in rowCalcs and to radOutput accumulator in checkRoomSufficiency.
  Column header subtext updated from "eff. ΔT50 × conv. factor" to
  "eff. ΔT50 × conv. × conn." to reflect actual calculation.
  74 window records and 6 door records added to construction_library.json.
  RdSAPUValuePicker reads from bundled JSON not DB — data was in DB (140 rows)
  but never merged into the JSON bundle.
- B26 — MVHR heat recovery efficiency stored as a percentage instead of a
  fraction — resolved, deployed 2026-11-06.
  Scope (from the data, not the UI): three rooms, one in each of three
  projects in three companies, not two. Rooms 15 (project 25) = 80 and 278
  (project 868) = 90 were live: rate > 0, MVHR term about -132 kW and
  -163 kW, so both projects showed negative totals. Room 132 (project 370) =
  90 was latent: rate 0, so the efficiency was ignored and nothing looked
  wrong, which is why the original count was "two projects". No
  design_params row was affected (project-level values all 0, null or a
  fraction), no pipe sections on any of the three, and project 25's MCS 031
  snapshot is built from EPC inputs, not the room calculation, so no stored
  output was wrong. 99 rooms held a correct fraction: both inputs were
  labelled "fraction", but manufacturers quote percent and nothing enforced
  the range (`max="0.95"` only limits the spinner arrows).
  Fix: engineers now type a PERCENTAGE; storage and the calculation stay a
  FRACTION. The only conversion is client/src/utils/mvhrEfficiency.js
  (parseEfficiencyPercentInput, fractionToPercentText, shouldSaveEfficiency;
  0 or 1-100 accepted, 0-1 exclusive rejected as "looks like a fraction",
  outside 50-95 warns). Invalid values stay a draft and are never saved; an
  invalid STORED value says so. Server backstop (server/validation.js):
  rooms and design-params routes reject mvhrEfficiency that is not a real
  number in 0..1, after the ownership check. updateRoom, whole-house apply
  and clear now return explicit results, check every save (Promise.allSettled)
  and name what failed; api.updateRoom resolves { error, status } on any
  non-OK status (including non-JSON 502 pages) and logs it. Dead SAP
  ventilation files deleted (sapVentilationCalculations.js treated the same
  field name as a percentage). Data fix: migration 026
  (fixMvhrPercentages, divides by 100, all-or-nothing, guarded per row,
  aborts on any value not in (1, 100]); rehearsed on a fresh production
  restore with scripts/b26_gate.mjs (21/21, every column of every row
  compared exactly), second run and re-run of 026 changed nothing, abort
  path tested. Production: 80 -> 0.8, 90 -> 0.9, 90 -> 0.9; straggler query
  0/0, contingency 027 (branch b26-contingency-027) not needed; smoke test
  passed. Owners of projects 25 and 868 to be told (draft email written).
  BUG CLASS: one quantity, two unit conventions, nothing enforcing which.
  A label is not validation; convert in exactly one place.
- B25 — Air permeability estimation pathway invalid (CIBSE DHDG 2026-01
  error, corrigendum DHDG-2026-1-COR-001) — resolved, deployed 2026-10-26.
  Existing 'estimated' projects frozen as legacy_sap with their q50 kept
  (migrations 023 and 025, identical heat loss figures checked on every
  project), new Table 2-11 default lookup, and an opt-in update flow that
  shows the consequences before the engineer commits. Details in the Project
  handover note claude/handover_b25_air_permeability_2026-10-26.md.
  Source for Table 2-11: DESNZ Research Paper Number 2025/002, "Baseline
  airtightness of the GB housing stock: Gathering evidence to improve
  airtightness in the UK housing stock" (Roberts et al.), September 2025.
  https://www.gov.uk/government/publications/gathering-evidence-to-improve-airtightness-in-the-uk-housing-stock
  Why it was not caught: 0.50 ACH x 20 = 10.0 m3/(h.m2) sat plausibly next to
  the true GB mean of 8.6, so every magnitude check passed; only a dimensional
  check would have caught it. The cancellation was documented in the UI help
  text as a property of the method, not recognised as an error. Signal class:
  "this reference data behaves oddly but consistently" can be about the
  reference, not our understanding of it.
  BUG CLASS: plausible output accepted as validation. For any new
  reference-data pathway, check units end to end, not just that the answer
  looks sensible (see DEVELOPMENT_PRINCIPLES.md section 11, item 6).
  The original design section (about 300 lines) was removed from this file on
  2026-10-28; it remains in git history before the docs-b25-wrapup merge and
  in the Project doc b25_design_archive.md.

---

## Feature backlog

### Priority 1 — Next sessions

~~**CIBSE DHDG 2026 corrigendum — air permeability rework (B25)**~~ — DONE
(deployed 2026-10-26). Migrations 023/025 froze every 'estimated' project as
legacy_sap with its q50 kept at full precision, so all existing heat loss
figures are unchanged; the SAP estimation tables and estimateQ50SAP are
deleted; new projects use the Table 2-11 default lookup (candidate picker,
engineer chooses); legacy projects show a superseded banner and an opt-in
update flow. See Bug tracker (B25), the "Superseded calculation methods"
design decision, and the Project handover note
claude/handover_b25_air_permeability_2026-10-26.md.

**Re-check projects using Stelrad Classic Compact K1 600×2000** (migration 029, 2026-11-22)
Migration 029 corrected its global output from 2234 W to 1960 W. Any
project scheduling it now shows 274 W less per radiator, so rooms may have
moved from covered to short. Query which projects reference the global spec
(radiator schedule rows → spec), re-check those rooms, and tell the owners
of any issued designs that changed. Company copies of the spec were not
changed — check whether any company copy still carries 2234 W.

**Unsaved edits silently discarded by project reloads**
About 25 actions reload the project from the DB, which throws away any
unsaved edits in memory without warning. Users lose work with no sign that
it happened. The proper fix is the single save path with a saved snapshot
(Priority 3, "Single design_params save path with a saved snapshot"); until
then, audit the reload calls and save or warn first.

**SMOKE_TEST.md and DEVELOPMENT_PRINCIPLES.md stay out of git (decision)**
Both stay in .gitignore because the repo is public: SMOKE_TEST.md section 11
documents an open access gap, and DEVELOPMENT_PRINCIPLES.md has personal
notes. Copies live in the Claude Project.

**Drop the 2026-10-23 remap backup tables (around 2026-10-31)**
remap_backup_20261023_sections and remap_backup_20261023_fittings were kept
as a safety net for the pipe library remap. Drop them around 2026-10-31 if
nothing has needed them, taking a snapshot first.

~~**Per-item markup implementation**~~ — DONE (2026-07). See Session log and
Design decisions. Migration 020 applied; company_category_markup_defaults
table + materials_list_items.markup_pct live on local dev; database.js,
server.js, api.js, QuoteBuilder.jsx, SettingsPage.jsx all updated and
smoke-tested by Simon on local dev machine.

**Editable / hierarchical materials categories — needs scoping session**
Raised while using the new per-item markup feature (2026-07): Simon wants
the ability to add sub-categories under the existing 9 fixed categories, or
possibly let each company fully customise their category set (rename, add,
archive), similar in spirit to a Xero-style editable chart of accounts.

Not yet scoped — deliberately parked rather than designed in the same
session that shipped per-item markup, because it's a materially bigger
change than it first appears:

- Categories are currently a **hardcoded closed enum** duplicated across two
  files (CATEGORIES in QuoteBuilder.jsx, MAT_CATEGORIES in SettingsPage.jsx),
  referenced as free-text strings (parent_category, category_key) with no
  DB-level referential integrity. Making them user-editable means promoting
  this to a real company_categories table — a structural change, not a
  content change.
- Renaming or archiving a category has real consequences for historical
  data: existing quote_snapshots bake in category labels at the time of
  snapshot; a live rename shouldn't silently alter what a past PDF/snapshot
  shows. Precedent: the "existing quotes are not touched or recalculated"
  principle from the per-item markup work applies here too — likely archive-
  don't-delete (Xero's own pattern for chart-of-accounts entries with
  historical transactions), not hard delete/rename-in-place.
- **Editable categories** (flat, rename/add/archive) and **sub-categories**
  (hierarchy) are two distinct features with different blast radius, not one:
  editable-flat is a data-source change; hierarchy changes the *shape* of
  every "group by category" operation in the app (Quote Summary rollups,
  RECC checklist scope-of-works assumptions, and the not-yet-built quote/
  contract PDF generator).
- Sequencing question resolved (2026-07): proceed with PDF generation now
  using the current fixed 9 categories; revisit category editability once
  Simon has clarified the actual use case (how deep nesting genuinely needs
  to go — likely much shallower than full accounting-style chart-of-accounts
  depth, since these categories serve quote presentation to a domestic
  customer, not tax/P&L structure). Building the PDF generator against a
  category model that might still change would design it against a moving
  target.

Next step: Simon to think through the actual use case (what sub-categories
he'd actually use day to day) before this gets scoped properly.

~~**Quote/contract document generation**~~ — DONE (2026-07). Full quote &
contract PDF pack shipped: quote cover letter, important information,
express request form, itemised quote (Scope of Works, category summary,
totals, payment schedule), MCS performance estimate, contract terms,
cancellation form, warranty. See Design decisions and Session log for
full detail, including the RECC-guidance reasoning that shaped which
content is mandatory vs. redesignable, and the field-mapping fixes found
through real-world testing.

**PDF template text formatting — needs a session**
Raised after real-world use (2026-07): the free-text template fields
(contract terms, scope of works, important information, etc.) currently
render as flat prose only — split into paragraphs on blank lines, no
markup interpretation. Headings, bold/italic emphasis, and bullet lists
typed into the Settings textareas don't render as such; they print as
literal characters. Not urgent — the pack is fully functional as plain
prose — but noted as a real gap toward a more professional-looking
document.

Not yet scoped. Options to weigh in that session, roughly by cost:
- Markdown-lite convention (`**bold**`, `- ` bullets, maybe `#` headings)
  translated to ReportLab's Paragraph markup at render time — keeps the
  plain <textarea>, moderate implementation cost
- A small fixed convention set (blank-line paragraphs as now, `- ` for
  bullets, one heading style) — cheaper, addresses the specific pain
  points already raised (headings, bullets) without full Markdown
  parsing
- Rich text editor in Settings (contentEditable or a small WYSIWYG
  library), storing structured content instead of plain text — most
  capable, biggest UI/dependency lift

Likely starting point: the small fixed-convention option, since it
directly targets what's actually been run into rather than committing
to a bigger rich-text project before knowing if the simpler version
is enough. Affects every template field across all the new PDF
generators (generate_contract_pdf.py, generate_quote_pdf.py's Scope of
Works section, generate_important_information_pdf.py, etc.) plus
pdf_helpers.py if a shared formatting-resolution function makes sense
there (mirrors how resolve_tokens() was centralised rather than
duplicated per generator).

**RECC checklist — remove RECC-specific framing**
The pre-send checklist in QuoteBuilder.jsx (CHECKLIST_SECTIONS, ReccChecklist
component) is useful and should stay, but RECC membership is not universal
among users and won't be an MCS requirement going forward. Remove "RECC"
labelling/badges from the checklist items and section framing; keep the
underlying checks (most reflect genuinely good practice regardless of RECC
membership) reworded to stand on their own.

**Pipe sizing PDF revision**
The pipe sizing PDF was built against the old JSON blob storage format for pipe
sections. That column no longer exists (pipe sections are now in their own
normalised table). PDF is currently outputting mostly zeros. Needs rewriting to
query pipe_sections + pipe_materials + fittings tables directly, same as the
UI does. Upload generate_pipe_sizing_pdf.py (or equivalent) to start.

**Survey form — load-back workflow**
The QR code launch and static HTML survey form exist. What's missing is the
server-side endpoint to receive submitted survey responses and load them back
into the project. Design question to resolve first: does the survey response
create/update rooms and elements directly, or does it create a pending import
the engineer reviews before applying? The latter is safer but more UI work.

Extended 2026-11-22 — survey capture without a signal: many survey sites
have no connection, so OHL is not used on site today (paper checklist, A3
grid pad sketches, phone photos of key items such as the consumer unit and
gas meter, then everything typed in at the desk). The survey form should
work offline: save on the device as the survey goes (IndexedDB or similar —
not localStorage alone, which is too small for photos), upload when back in
signal, and survive the browser being closed. Photos attached to a room or
element (consumer unit, gas meter, window labels, loft insulation depth),
stored in R2 (see Storage architecture note). Upload is idempotent (each
survey and photo carries a client-generated ID), so a retried upload never
creates duplicates. The pending-import review screen above is where
offline captures land. Aim: cut the desk input time (about 2.5 hours for a
straightforward house).

**Quote builder and RECC checklist — plan gating**
The Materials & Quote tab currently shows the full quote builder and RECC
checklist to all users including free/single-project plan. These features
are only relevant to MCS-accredited engineers on the multi-project plan.

Proposed behaviour (matching customer pack button pattern):
- Materials list: visible to all users (useful for single-project/DIY)
- Quote section: grayed out with "available on multi-project plan" for
  free/single-project users; fully active for pro/beta plan users
- RECC checklist: same gating as quote section

Implementation: pass currentUser into QuoteBuilder.jsx; derive
canUseQuote = currentUser?.plan === 'pro' || currentUser?.plan === 'beta';
render quote and checklist sections conditionally or with disabled overlay.
Mirrors the pattern used for the customer pack button in RadiatorSizing.jsx.

**Element type data integrity enhancements**
Two related improvements to prevent silent heat loss errors caused by incorrect
default ΔT values on element creation. Both follow the Ground Floor (Slab) /
Ground Floor (Suspended) type-split precedent already in the codebase.

*1. Ceiling (below unheated loft) element type*
Currently the tool uses RdSAP's "insulation at joists vs insulation at rafters"
framing for roof/ceiling elements. This is technically correct (it identifies
where the thermal boundary sits) but is opaque to engineers unfamiliar with
the RdSAP convention — "insulation at joists" does not obviously mean "this
element is a ceiling losing heat to a cold loft." Discovered during real-project
review: easy to miscategorise, and the error inflates heat loss for that room.

Add "Ceiling (below unheated loft)" as an explicit element type, mirroring the
Ground Floor split. This makes the thermal boundary unambiguous in the UI
without requiring prior knowledge of the RdSAP convention. The RdSAP
"insulation at joists" type can remain for backwards compatibility or be
migrated. Carries full external design ΔT (same as an external wall), not zero.

In-app help implication: the existing in-app help backlog item should include
a tooltip for roof/ceiling element types explaining the thermal boundary
distinction — this is the most common miscategorisation point for new users.

*2. Auto-set customDeltaT = 0 for elements between heated spaces*
New elements currently inherit the room's full design ΔT regardless of type.
For internal elements between two heated spaces (internal wall, internal
ceiling to heated room above, internal floor to heated room below) this
silently overstates heat loss. Zero is the correct default and the safer
error direction — an underestimate here is minor; an overestimate propagates
into radiator and pipe sizing.

Prerequisite: confirm ELEMENT_TYPES already distinguishes "internal to heated
space" from "internal to unheated space" (or add that distinction first).
"Ceiling (below unheated loft)" and "Roof (insulation at joists)" must
explicitly carry the full external ΔT and must not be included in the zero-ΔT
auto-set group. Implementation follows the existing updateElement handler
pattern for Ground Floor (Slab).

**Decimal place consistency sweep**
Several fields display excessive decimal places (up to 12dp in element area
calculations and other numeric outputs). Needs a methodical component-by-component
sweep to enforce consistent display precision.

Precision rules (display only — never round calculation inputs or intermediates):
- Area: 2dp
- U-values: 3dp
- Heat loss (W): 1dp; (kW): 2dp
- Temperatures: 1dp
- Flow rates: 1dp
- W/K coefficients: 2dp
- Percentages: 1dp

Approach: work through each tab's rendered output in turn — RoomEditor/
ElementEditor, Summary, RadiatorSizing, PipeSizing — applying toFixed() or
a shared formatNumber() utility at display time only. Calculation functions
must remain unchanged. A shared util (e.g. fmt.area(v), fmt.kw(v)) would be
cleaner than scattered toFixed() calls and makes future changes easier.

**Calculation basis export (CSV + PDF)**
Third-party technical reviewers (local authority building control, MCS auditors,
collaborating engineers) currently cannot verify the inputs behind a heat loss
figure — only the outputs are visible in the existing reports. This is a known
gap across heat loss tools and a meaningful differentiator to address.

What needs to be exportable:
- Design parameters: external design temp, reference temp, climate region,
  thermal bridging category, ventilation method
- Per room: name, floor area, volume, internal temp, ceiling height,
  exposed envelope area, ventilation method, ACH/infiltration rate,
  ventilation loss (W)
- Per element (within each room): type, description, gross area, net area
  (after window/door deduction from parent wall), U-value, U-value source,
  thermal bridging addition, effective U-value, design ΔT, design fabric
  loss (W), reference ΔT, typical fabric loss (W)
- Totals: per-room and building-level fabric loss, ventilation loss,
  generator load, emitter load

Two export formats serving different audiences:

CSV — flat/denormalised (one row per element, room data repeated). Allows
independent verification in Excel. Directly serves the open-data principle
— a user can take their data out of OHL and into any other tool. Server-side
generation is straightforward from existing normalised tables.
New route: GET /api/projects/:id/export/csv

PDF — dense room-by-room technical appendix, effectively a full Worksheet A2
for every room showing all element inputs. For formal submission alongside
the design report. ReportLab can handle it but layout needs care — consider
landscape A4 or A3 for the element tables. New Python generator:
generate_calculation_basis_pdf.py, following existing generator pattern.
New route: POST /api/generate-pdf/calculation-basis

Both exports should be accessible from the Summary tab (where the other
report exports live), clearly labelled as "Full calculation data — CSV" and
"Full calculation data — PDF". No plan gating — this is a core transparency
feature appropriate for all user tiers.

Additions (2026-11-22, design options roadmap):
- **Project U-value library section** — every U-value record in the
  project's library with name, value and source, including records not used
  by any element. A reviewer sees the whole basis, not only what was applied.
  In the CSV this is a second file (or a second sheet in a zip), since it does
  not fit the one-row-per-element shape.
- **Option to leave out customer details** (name, address, phone, email).
  Default to leaving them out for exports meant for third parties (e.g. the
  Retrofit West technical team reviewing installer calcs, or a customer
  passing their design to an installer). Customer details are personal data;
  an anonymised export avoids GDPR questions when the file is passed on.
  The installation postcode/region is still needed for design temperatures —
  export the climate region and design temps, not the address.
- **Machine-readable companion**: the full JSON export (see "Project
  serialiser" below) is the format for another tool, or OHL itself, to
  import. CSV is for people checking the work; JSON is for machines.
- Use case that drove this: a customer sharing their design with an
  installer who uses another tool, and technical teams (e.g. Retrofit West)
  checking the basis of installer calcs. Other tools show selected outputs
  and do not allow the inputs to be exported — this is a positioning point
  for the open-source approach.

**Flow-temperature comparison of existing emitters (read-only)** (new 2026-11-22)
Customers ask how well their existing emitters would work at different flow
temperatures before deciding on upgrades. Today this means deleting and
adding emitters, then reinstating the schedule. A read-only comparison
removes that.

What it shows: one table, rooms down the side, a column per flow
temperature, each cell the room's coverage (% of emitter load) with the
existing emitters, shortfall in W, and pass/fail colour. Uses the existing
sufficiency calculation (checkRoomSufficiency / calculateOutputAtMWAT,
including the connection factor fixed in B21) — no new calculation, no
schema change, nothing saved.

Choosing the columns: do not hard-code 55/50/45. Calculate the lowest flow
temperature at which the existing emitters cover every room (the existing
minimum-flow-temperature calculation), then step down in 5 °C steps (or a
user-set step) to a floor. A leaky house gives 55/50/45; a well-insulated one
gives 40/35/30. Allow the engineer to type extra columns.

Assumptions to state on screen: system ΔT (flow − return) held at the
project value for every column; n-exponent fixed at 1.3 (see "Per-model EN
442 n-exponent selection") — the error from that grows as MWAT drops, so
note it at the low columns.

Printable: a one-page PDF of the table for the customer (pairs with the
"Options summary" idea below). This is step 1A; proposed upgrades per flow
temperature, each with its own MCS 031, is the scenarios work (Priority 3,
"Scenarios inside a project").

**Room temperature comparison column — minimum vs chosen design temperatures** (new 2026-11-22)
Show each room's heat loss at the minimum design temperature (CIBSE DHDG
table value for the room type) beside the heat loss at the chosen design
temperature, plus generator load in both columns. Tells the customer whether
their comfort choice, not the fabric, is what decides the heat pump size
and emitter upgrades. Calculated display only, nothing saved.

TRAP — boundary ΔT: boundaries are stored as customDeltaT = Ti − Tadjacent
(see Design decisions, "Unheated space / party wall delta T"). Recalculating
at a lower Ti with the stored ΔT moves the adjacent temperature with it,
which is wrong. The minimum-temperature column must derive
Tadjacent = Ti,chosen − customDeltaT and hold it fixed. For elements between
two heated rooms, the room next door is also at its minimum temperature, so
the ΔT must come from both rooms' minimum temperatures. Get this wrong and
the figures look plausible but are wrong (B25 bug class). Write a test case
with an internal wall between rooms at different temperatures and a
fixed-ΔT boundary to an unheated space.
Needs: a room-type → minimum design temperature lookup (reference constant
in utils, per the Design decision on reference data), and the room type
recorded on each room (check whether it already is).

**Project serialiser — duplicate project, JSON export/import, reference fixture** (new 2026-11-22)
One server-side function that serialises a whole project (design_params,
rooms, elements, segments, project U-value library, emitter schedule,
radiator specs referenced, pipe sections and fittings, MCS 020/031 inputs,
materials list, quote) to JSON, and one that rebuilds a project from it in a
single transaction. Three features from one piece of code:

1. **Duplicate project** — for design options until scenarios exist.
   Variant group: new projects.parent_project_id and a variant label
   ("Option A", "Option B"). Shown grouped under the parent on the dashboard
   and Kanban, not as separate jobs. Variants should not count against plan
   project limits. Duplicate copies the heat loss, so a correction in one
   variant does not reach the others — show "duplicated from X on date" on
   the variant so the engineer knows. Choose per copy whether to include the
   quote and quote snapshots (usually not).
2. **JSON export/import** — open-data portability; the machine-readable
   companion to the calculation-basis CSV. Import goes into the caller's
   company only. Include a schema version field in the JSON from day one.
3. **Reference project fixture** — export the reference project once and let
   the Playwright suite restore it before each run (see Testing, "Reference
   project drifted silently").

Rules:
- Import/duplicate must create design_params through
  designParams.createForProject, never raw inserts (see Priority 3, "design_params
  q50 column default disagrees with the method default").
- New IDs everywhere, with an old → new map for foreign keys (elements →
  rooms, child elements → parent wall, pipe sections → rooms, materials →
  radiator schedule rows).
- Radiator specs: company/global specs are referenced, not copied; on
  import into another company, a spec the caller cannot see must be copied
  into the caller's company or the import refused (see the radiatorSpecId
  check in claude/handover_security_ownership_2026-11-18.md).
- U-values: anchored to named library records (Design decision "U-value
  manual override — not implemented") — copy the project library records,
  keeping names and sources.
- Security checklist (DEVELOPMENT_PRINCIPLES.md §4.6): source project
  ownership on export/duplicate; every ID in an imported file is untrusted.
- Add any new table to the serialiser when it is added to the schema — put
  this in the four-layer rule checklist, or the serialiser silently drops it
  (same bug class as the api.updateRoom payloads).

### Priority 2 — Before first company subscriber

~~**Company details settings tab**~~ — DONE (June 2026)
Company name, MCS number, RECC number, address, postcode, email, phone, website
fields implemented. Cover letter template with merge token support added.
Logo upload deferred — needs logo_url column and storage solution (future).

**Unregistered users: quote pack** — consider removing the quote pack for
unregistered (anonymous free trial) users.

**Multi-project note for installers** — consider a note for installers who
manage several projects, inviting them to ask for a beta multi-project
account with the project Kanban.

**Anonymous expiry: edits don't extend it** — a tab left open for more than
48 hours without reloading can hit the expiry mid-session, because edits
don't extend it (only GET /api/anonymous/project on app load refreshes
expires_at). Rare, but it loses a user's work silently.

**Anonymous expiry: scheduled cleanup** — expired anonymous projects are only
deleted when the server restarts (cleanupAnonymousProjects at startup), so
retention depends on how often it restarts. A scheduled cleanup would make
"deleted after 48 hours" true in practice and not just from the user's side.

**Independent status page for outage communication**
Raised 2026-07 after a Railway hardware-failure outage (their infrastructure,
not OHL code/DB — confirmed via Railway's automated incident email; no
action was needed, service resumed on its own). Highlighted a real gap:
Simon currently has no way to tell users "we know, we're on it" during an
outage, which matters once there are paying users relying on the tool.

Requirement: must be hosted independently of Railway, otherwise it shares
the same failure mode it's meant to cover for.

Options considered, by effort:
- Dedicated status-page tool (Instatus, Statuspage, Better Stack) — separate
  URL (e.g. status.openheatloss.com), manual "investigating" post takes
  under a minute, free tier likely sufficient for solo use. Recommended
  starting point.
- Static status.html on existing Krystal cPanel hosting (already used for
  the marketing site, so genuinely independent of Railway) — zero cost,
  but manual FTP/file-manager update is clunkier mid-outage than a
  dashboard button.
- Automated uptime monitoring (UptimeRobot, Better Stack) pinging the app
  and updating the status page itself, plus alerting Simon by email/SMS
  before a customer notices — parked until downtime has a direct cost
  (revenue/trust), not needed for a solo pre-revenue tool.

Sequencing: start with the dedicated tool option (cheap, fast, solves the
actual need) once this reaches the top of Priority 2; automated monitoring
is a later refinement, not a prerequisite.

**User management settings tab** (currently a placeholder)
Ability for a company admin to invite additional users (send email link, user
sets password, gets linked to company_id), view active users, and
deactivate users. Requires transactional email (Resend recommended).
Role model: admin | user (simple two-tier is enough for now).

Extended 2026-11-22 — per-project access within a company: from the Users
section of company admin, an admin can set a user's access to all company
projects or to selected projects, as read-only or edit. Several users have
asked for multi-user accounts; this is a core paid (multi-project plan)
feature. Uses the same access model as customer sharing — see Priority 3,
"Project access model". Do not build a separate permission check for this.
Before two people can edit one project, the save version check (Priority 3)
must be in place, or the last save silently wins.
Deactivating a user must keep their name on what they did (designer of
record on issued designs); deactivate, never delete.

**Customer project share**
Engineer sends a share link to the client. Link opens a read-only HTML page
(or tab-based view matching the current tool style) showing:
- Project summary (address, design temps, heat loss)
- Heat pump and cylinder selection with SCOP estimate
- MCS performance estimate
- Emitter schedule (room by room)
- Quote totals (customer-facing category totals only, not the materials breakdown)

Implementation options:
- Signed time-limited token in the URL (no login required for client)
- Shared view rendered server-side or as a React route with `?token=` param
- Tab layout preferred over a long single page (better client UX)
- No editing capability — strictly read-only

This is a meaningful differentiator — the leading tools do this but their
shared view is a single long page that's hard to navigate.

Extended 2026-11-22 — two-way sharing by email:
- Either side can share: an installer shares with their customer, or a
  customer (registered free/single-project user) shares their own project
  with an installer by entering the installer's email.
- Sharing between accounts in different companies is READ-ONLY, plus an
  "Import a copy into my account" button (uses the Project serialiser,
  Priority 1). Edit access is only within a company (User management).
  Reasons, recorded so this isn't reopened casually:
  - Designer of record: a customer editing an installer's issued MCS design
    would change the figures issued under the installer's name.
  - Concurrency: reloads discard unsaved edits and room/design-params PUTs
    replace the whole record (Priority 3), so two editors in two companies
    would silently overwrite each other.
  - Ownership and billing: an imported copy belongs to the importer's
    company and counts against their plan; the original is unchanged.
- An email that isn't a registered user gets an invitation; access is granted
  when they register with that email. Anonymous projects cannot be shared
  (the customer registers first — also a sign-up route).
- Owner can see who has access and revoke it. Log share, revoke and import
  events.
- Token link (above) and account share are two ways to grant read access
  through the same access model (Priority 3, "Project access model"), not two
  separate systems.
- What a read-only viewer sees: customer → the customer view above; installer
  receiving a customer's project → the full project read-only, including
  inputs (the calculation-basis export is available to them).
- Plan gating: keep read-only sharing free — it is part of the open-data
  position, and every shared design shows OHL to another installer.

**Quote versions — view and issue a saved quote** (new 2026-11-22)
quote_snapshots exist (immutable JSONB per snapshot). Wanted: open any saved
snapshot in the same Quote screen as the current quote (read-only, clearly
labelled "Saved version — date/label"), compare it with the current quote,
and generate the quote pack from it. Optionally "restore as current quote".
Driver: one customer went initial design & quote → all column radiators →
back to panels with accepted shortfall → heat pump location changes. Each
change took a long time to rework.
Check first (upload QuoteBuilder.jsx and the snapshot create/read routes):
what a snapshot actually stores. The quote pack also pulls the live MCS 031,
emitter schedule and possibly MCS 020; issuing an old quote against emitters
that have changed since produces a mixed pack. Either the snapshot captures
those too, or the pack from a snapshot must refuse/warn when they have
changed since the snapshot. Changes to emitters and heat pump location are
beyond what a quote version can hold — that is the scenarios work
(Priority 3). Not a big priority on its own.

**Automatic payment-stage recalculation** (new 2026-11-22)
The payment schedule (deposit, further advance, balance minus BUS grant)
does not recalculate when the quote total changes; stages have to be updated
by hand and are easy to forget. Store each stage as a rule (percentage of
total, or fixed amount, or "balance") and calculate the amounts from the
current total. Existing quotes keep their stored amounts (per-item markup
precedent: never silently change an issued quote); new quotes, or a quote the
engineer explicitly switches over, use the rule. Show a warning on any quote
whose stored stages no longer add up to the total. Deposit cap rules
(Consumer Contracts / MCS, as used in the quote pack) can be checked against
the calculated deposit.

**Issued design revisions** (new 2026-11-22)
When a design or quote is sent, freeze the whole thing as a revision:
"Rev A — issued 12 Nov to customer". Later changes become Rev B on the next
issue. A revision records what was issued (heat loss report figures,
emitter schedule, MCS 031 and MCS 020 snapshots, quote snapshot, the
customer pack PDF itself or the data that generated it), who issued it, to
whom and when. Gives MCS an audit trail and joins the separate pieces that
already exist (quote_snapshots, MCS 031/020 snapshots) into one record, so
a pack can never mix versions (see "Quote versions" above).
- The project shows its current revision and whether anything has changed
  since it was issued ("changed since Rev A: 2 rooms, emitter schedule"),
  extending the pipe-section staleness pattern.
- Issued revisions are never edited or deleted (per-item markup precedent).
- With scenarios (Priority 3), a revision belongs to a scenario.
- With multi-user (User management), the issuer is the designer of record.
- Store the generated PDF in R2 so "what exactly did the customer receive"
  can be answered years later, even after generator code changes.
Most useful single addition from the 2026-11-22 roadmap session.

**Options summary for the customer** (new 2026-11-22)
A one-page PDF (and a section of the customer share) comparing options side
by side: flow temperature, rooms short and by how much, emitter changes,
heat pump, SCOP, annual kWh and running cost, and price. This is the
document customers actually decide on — the column-vs-panel customer
needed exactly this. Works first from the flow-temperature comparison and
duplicate-project variants (Priority 1), later from scenarios.
PREREQUISITE: fix "SCOP estimator uses the W/K line through zero load"
(Priority 4 — move it ahead of this). Comparing options makes small SCOP
errors decide the choice between them.

**Running cost from a tariff** (new 2026-11-22)
Turn annual kWh into pounds: standing charge, unit rate, optional
time-of-use rates (share of heat pump use in each band), and the customer's
current fuel for comparison (gas unit rate and standing charge, or annual
gas bill / kWh if known). Customers decide on pounds, not SCOP. Feeds the
options summary and the customer pack. State that it is an estimate and the
tariff used; tariffs are user inputs, not reference data. Links to the
measured-vs-calculated check (Priority 4), which uses the same gas usage
figures.

**Design completeness checklist for each project** (new 2026-11-22)
A panel showing what is done and what is next: heat loss, emitter sizing,
pipe sizing, MCS 020, MCS 031, DHW, quote — with gaps and stale items
flagged before anything is issued (e.g. pipe sections stale, MCS 031
snapshot older than the heat loss, rooms short with no accepted-shortfall
note). Cuts checking time, steers free users past heat loss & summary (where
most stop today), and gives the MCS MIS 3005-D checks a natural home. Derive
every item live from the project — store nothing, so it cannot drift.
Pairs with issued design revisions (block or warn on issue when items are
open) and with the RECC checklist rework (same idea at quote level).

**Faster input — duplicate a room or floor, apply a construction to many elements** (new 2026-11-22)
Check first what OHL already has. Wanted if not: duplicate a room (with
elements and segments) and a whole floor; select several elements and set
one U-value record (or element type, or thermal bridging) on all of them;
"replace U-value X with Y everywhere in this project". Aim: the 2.5-hour
desk input on repetitive houses. Bulk changes must go through the same save
path as single edits (not a new hand-rolled payload) and recalculate
exposed envelope where needed (B17–B19 bug class).

**Bay window function** (new 2026-11-22)
Bays are broken into segments by hand today. A spec has been drafted ("OHL
bay window function: spec"); Simon to review its open questions and worked
examples, then build. Same family as the existing single-slope / vaulted
ceiling and room segment functions. Not a drawing-based input (decision:
OHL avoids floor-plan drawing input — irregular shapes, mansards and mixed
constructions made it a pain).

**Standard kit list for each heat pump model** (new 2026-11-22)
A saved kit list per heat pump model (unit, cylinder, controls, valves,
fittings, ancillaries) that loads into the materials list in one go, so the
whole order can go to one supplier and arrive on one pallet, even if it
sometimes costs a little more. Company-scoped, same shape as
materials_library. Applies the company category markup defaults on import
(as the radiator schedule import does).

**Review comments on a shared project** (new 2026-11-22)
For design checks for other installers: an installer shares a project
read-only (Customer project share) and the reviewer leaves comments on the
project, a room or an element, which the owner sees and resolves. Turns
sharing into a route for a design-check service without OHL looking like a
sales channel. Depends on the project access model (Priority 3). Comments
need their own access rule: a read-only viewer may comment only if the
owner allows it.

**In-app help**
The tool contains significant domain knowledge that many users won't have.
U-values are the primary pain point — most engineers and self-builders don't
have an intuitive feel for typical values, what affects them, or how to find
certified values for specific products. Help content needed:

- **U-value explainer** — what a U-value is, typical ranges by element type
  (wall 0.18–2.1, window 1.0–5.0, etc.), where to find certified values
  (manufacturer datasheets, BEIS/BRE certified products, RdSAP as a fallback),
  and when RdSAP defaults are appropriate vs when a certified value is required
- **Per-field tooltips** — brief contextual help on fields where the correct
  input isn't obvious (thermal bridging addition, Te,ref, air permeability,
  design flow/return temps)
- **MCS compliance notes** — what the MCS audit actually checks; which fields
  feed the MCS 031 output and why they matter
- Tab-level "what is this for?" collapsible panels, matching the instruction
  video structure Simon is already recording

Implementation note: keep help content in JS/JSX constants (same rationale as
reference data — version-controlled, bundled, no round trip). A `helpContent.js`
file in utils would work well.

**Marketing website**
openheatloss.com currently serves the app directly. A search for "open heat
loss" returns the GitHub repo and an early YouTube video but no direct link to
the app or any explanatory landing page. This is a meaningful gap as the tool
becomes more widely known. Subdomain split recommended — app at
app.openheatloss.com, static marketing site at openheatloss.com. Four complete
static HTML pages already built (index, for-engineers, for-self-builders,
how-it-works). Hosting options: Cloudflare Pages or shared hosting.

**React error boundary per tab** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
A render error in one tab currently blanks the whole app (the blank-screen
failures in SMOKE_TEST.md section 8A). An error boundary around each tab
would contain the failure to that tab and show a message instead.
Concrete case (B26 testing, 2026-11-01): one anonymous project with no
design_params row crashed AirPermeabilitySettings on load, and because the
login button lives in the anonymous banner, the user could not even log in
until the project was deleted.

**Anonymous project creation is not one transaction** (found B26)
POST /api/anonymous/project creates the project row and then the
design_params row separately. If the second insert fails (it did on a
pre-migration local DB), a half-created project is left behind and keeps
crashing the browser that holds its anon_token. Wrap both inserts in one
transaction.

**/api/health and an uptime monitor** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
Add a cheap /api/health endpoint and point an external uptime monitor at it,
so an outage is noticed before a user reports it. Pairs with the
independent status page item above.

**Unsaved-changes indicator in PipeSectionEditor** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
Show when the open pipe section has edits that are not yet saved.

**Fittings unit_cost** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
Add a unit_cost to fittings. See the handover note for the detail.

**Pipe sizing take-up: only 7 of 100+ accounts have saved a pipe section**
(unmerged item from handover_pipe_library_fix_2026-09-30.md)
Worth understanding why before more work goes into the pipe library: whether
users do not find the tab, find it too hard, or do not need it.

### Priority 3 — SaaS infrastructure (before scaling beyond ~5 companies)

**Full sub-resource ownership verification + project access model** (merged 2026-11-22)
Currently rooms, elements, u-values etc. use lightweight project-lookup helpers
(getProjectIdForRoom etc.) to check company ownership. This is correct but not
bulletproof — a malicious request with a valid session but wrong company_id
could theoretically probe. Before multi-company scale, every sub-resource PUT/
DELETE should join back to projects.company_id and verify against req.user.companyId.
One session to do this systematically across server.js.

Merged with the access model needed for sharing and multi-user (2026-11-22),
so the routes are reworked once, not twice:
- New table project_access (project_id, user_id or company_id, or a share
  token; role 'read' | 'edit'; granted_by; created_at; revoked_at).
- Owning company keeps implicit full access (projects.company_id). Company
  users' per-project access comes from User management; cross-company and
  token shares are read-only (Customer project share).
- Replace ownsProject with two helpers, canRead(project, req) and
  canEdit(project, req), deny by default (same shape as ownsRadiatorSpec in
  the 2026-11-18 security work). Every GET uses canRead, every
  POST/PUT/DELETE canEdit, every sub-resource joins back to its project
  first.
- Update the SECURITY.md route registry for every route in the same pass.
- Row-level security (below) can then mirror project_access.
- Which features need which role (e.g. generating a quote pack or MCS 031
  is an edit action; exports are read) — decide per route and record it in
  SECURITY.md.

**Save version check before multi-user edit** (new 2026-11-22)
Optimistic concurrency: rooms, elements, design_params, emitter rows and
quotes carry an updated_at (or integer version); every PUT sends the version
it loaded, and the server refuses the save (409) if the record has changed
since. The client shows "changed by X since you opened it" and reloads that
record, never the whole project, so other unsaved edits are kept. Required
before two users can edit one project (User management). Pairs with "Single
design_params save path with a saved snapshot" and "Room and design-params
updates replace the whole record" — do those first or together.

**Scenarios inside a project ("Option C")** (new 2026-11-22; earlier
design discussion: first-class scenario records with their own design
params and emitter schedules, emitter snapshot as precursor)
The long-term model for design options. Options vary at two layers:
- Fabric layer — rooms, elements, U-values, room temperatures: the heat
  loss. Shared by every scenario; one source of truth.
- System layer — flow/return temperatures, emitter schedule (existing
  kept / existing replaced / new), heat pump model and location (MCS 020
  inputs), pipe sections, MCS 031 snapshot, materials list and quote: one
  set per scenario.
One scenario is marked as the design (used for the Kanban, the customer
pack and submission); others are options. Each can issue its own MCS 031
and quote. The customer share shows the scenarios side by side.
Depends on: the single design_params save path (flow temperature lives in
design_params); pipe section staleness per scenario; materials import per
scenario; MCS 031/020 snapshots gaining scenario_id. Migration: every
existing project gets one scenario holding its current system-layer data.
Sequencing: ship duplicate project (Priority 1) first and use it on real
jobs; what actually varies between options in practice decides this data
model. Not something to design before then.

**Quote reference numbers counted across all companies** (found 2026-11-18)
Quote references use a global COUNT of this year's quotes, so the number
leaks quote volume between tenants and two companies can collide. Needs a
per-company sequence (e.g. company_quote_sequences row per company per
year, incremented in the same transaction as the quote insert) before wider
SaaS. Existing references stay as issued.

**Update SECURITY.md after the 2026-11-18 security session**
Route registry to match: radiator spec PUT/DELETE (ownsRadiatorSpec), POST
/api/projects (requireAuth, client/address ownership), address link and
client address routes, GET u-values (gap closed), getCompleteProject
anonymous token rule, radiatorSchedule radiatorSpecId check. Correct the
PDF routes wording ("verified via project ownership" → requireAuth, render
posted JSON, only DB read is the caller's own company). Also check
SMOKE_TEST.md section 11: it lists the GET u-values route as a known open
gap, now closed.

**api.updateQuote / PUT /api/quotes/:id payload audit**
The quotes update handler in server.js uses the same hand-rolled, manually-
listed payload pattern that api.updateRoom used before the buildRoomPayload
consolidation (see 2026-06 session log). Every field added to the quotes
payload (most recently advance_amount; imminently the per-item markup work)
requires manually editing the SQL and the destructure in this one handler,
with no whitelist helper and no safety net if a field is missed. Same bug
class as the resolved api.updateRoom issue — deliberately deferred rather
than fixed inline during the advance_amount bug fix (2026-07) and the
per-item markup design work, to avoid conflating a structural refactor with
either of those focused changes. Do this once, after the per-item markup
work lands, so the audit accounts for the final field set rather than
needing to be revisited twice more.

**Auth hardening / SaaS auth layer**
Current: bcrypt + JWT in httpOnly cookies, hand-rolled. Works fine for small
scale. For a paid SaaS with multiple companies: consider Auth0 or Clerk (both
have generous free tiers) or hardened Passport.js. Adds social login, MFA,
session management. Not urgent — current auth is sound for early beta.

**Stripe billing integration**
When paid plans go live. Stripe handles PCI compliance, subscription lifecycle,
customer portal. Webhooks update users.plan in the DB. ~2 sessions to integrate.

**Row-level security**
Postgres RLS policies as a belt-and-braces layer under the application-level
company_id scoping. Worth adding before going beyond a handful of companies.

**design_params q50 column default disagrees with the method default (B25)**
New-project defaults now live in three places: createNewProject (client),
designParams.createForProject (server) and the design_params column
defaults. They agree except q50, whose column default is still 12.0 beside
an air_permeability_method default of 'default_table' (8.6 is the Table 2-11
all-dwellings mean). Harmless today: every create goes through
createForProject, which sets both explicitly. If another way to create a
project is added (import, public API), it could inherit a method and q50
that disagree. Fix then, or before: ALTER q50 SET DEFAULT 8.6 in a migration,
or route every create through createForProject.
(2026-11-22: the Project serialiser in Priority 1 is that "other way to
create a project" — fix this in the same piece of work.)

**Single design_params save path with a saved snapshot**
The app has eight separate places that save design_params (App.jsx: main
Save, saveDesignParams for the MCS tabs, the postcode auto-apply in
loadProject, applyMCSFromPostcode, handleSaveInstallAddress; Summary.jsx:
three direct calls), each sending the current in-memory state, with no
shared saved-state tracking. (Counted as "seven" in the commit 4
discussion; grep api.updateDesignParams gives eight.) A single save path that records what was last saved is
worth doing before the SaaS multi-user work: it is also what an "unsaved
changes" warning and any audit trail would need. (B25 commit 4's readout
compares against "when this project was opened" for this reason.)
The narrow auto-save in the air permeability section (B25 commit 4b: each
discrete choice and each typed q50 on blur saves via saveDesignParams) is a
stopgap; this single save path with saved-state tracking is still the proper fix.

**DB snapshots before migrations**
Always snapshot before any SQL touching live data. The Railway TCP proxy was
deleted after the 2026-10-23 Railway security incident, so there is no
standing public route to the database. To take a dump: create a temporary
new TCP proxy (Postgres service > Settings > Networking), take the dump, and
delete the proxy straight afterwards. Run pg_dump in your own terminal and
never paste the connection string or the dump into an AI session. Use the
custom format (restorable with pg_restore, including to a scratch DB for
rehearsal):
  pg_dump -Fc --no-owner --no-acl "$PROXY_DATABASE_URL" \
    -f backup_$(date +%Y%m%d_%H%M%S).dump
Beekeeper Studio is installed for GUI DB management; it needs the same
temporary proxy.
Before starting, check Railway's status page for open deployment incidents.
Dumps contain customer data: never upload them to any cloud service, and
delete them and any scratch databases after a few days. See
DEVELOPMENT_PRINCIPLES.md sections 9 and 11.

**API client does not check HTTP status**
Most calls in api.js do fetch().then(r => r.json()) without checking
r.ok, so a 4xx/5xx response is treated as data and failures pass silently.
See the request helper item below; fixing it there covers every call.
B26 fixed api.updateRoom only (resolves { error, status } on any non-OK
status, logs it, tested in client/test/apiUpdateRoom.test.mjs); the rest,
including updateDesignParams, still do not check.

**Room and design-params updates replace the whole record** (found B26)
PUT /api/rooms/:id (and design-params) write every column from the body, so a
partial body silently resets the missing fields to defaults. Every current
client sends the full payload (buildRoomPayload / buildDesignParamsPayload),
so nothing is broken today, but any new caller (import, public API, a quick
console test) would blank data. Consider COALESCE-on-missing or a strict
"full payload required" check.

**Segment recalculation ignores whether the room save worked** (found B26)
_recalcRoomFromSegments (and the radiator connection-type handler) call
api.updateRoom without checking the result. If saving a recalculated volume
fails, the room keeps its old volume with no message, and volume feeds the
ventilation and minimum air-change figures: a silent wrong heat loss. Same
bug class as B26. Check the result and report it, as updateRoom now does.

**Whole-house MVHR apply has no rollback** (B26, accepted)
applyWholeHouseMVHR saves each room and then design_params. If some saves
fail, it reports exactly what failed but leaves rooms partly switched. If the
design_params save fails, the reload also blanks the values the engineer
typed. Rare (only after a failed save); a single transaction route would fix
both.

**Retire design_params.pipe_sections and circuits JSONB columns**
Both still exist (seen in the B26 schema check, 2026-11-01), contrary to the
Architecture note below. Confirm nothing reads them, then drop in a migration.

**One design_params row has a null mvhr_efficiency** (seen B26, minor)
Probably an old row from before a default was set. Check the create paths
set it, then backfill 0.

**api.js request helper** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
One shared request function in api.js (status check, JSON parsing, error
handling) in place of the repeated fetch().then(r => r.json()) pattern.

**config.js** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
See the handover note for the detail.

**DEPLOYMENT.md** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
Write down how the app is deployed (Railway services, variables, migrations,
DNS) so it does not live only in memory.

**Make ensureGlobalForCompany cheap** (unmerged item from handover_pipe_library_fix_2026-09-30.md)
Make ensureGlobalForCompany cheap to call. See the handover note for the
detail.

**Railway Postgres minor version update**
Apply the pending minor version update to the Railway Postgres service.
Take a snapshot first (above), apply it at a quiet time, then run
SMOKE_TEST.md.

### Priority 4 — Calculation / standards extensions

**SCOP estimator uses the W/K line through zero load** (found B27, 2026-11-11)
calculateSpaceHeatingScop() is fed heatLossCoefficient = generator load /
(Ti_avg − Te,design), i.e. the same through-zero line that B27 removed from
the modulation check. On CIBSE 2026 projects the real load line is flatter
(slab floors at Te,ref, fixed customDeltaT boundaries), so demand in mild
weather — where most heating hours fall — is understated, and the flow
temperature from weather compensation with it. Likely effect: SCOP and annual
kWh slightly off; direction and size to be checked on the reference project
before changing anything. Options: give the SCOP bins the same two-point
load line (Q_generator at Te,design, Q_typical at Te,ref) via a shared
"building load at Te" helper next to calculateMinModulationTemp(), or
document the simplification. Also: avgInternalTemp is an unweighted mean
across rooms (a small 22 °C bathroom counts the same as the lounge); weight
by load or area if the W/K figure is kept. Upload scopCalculations.js to
start. Note SCOP feeds the customer pack and quote pack PDFs.
(2026-11-22: prerequisite for "Options summary for the customer" and
"Running cost from a tariff" in Priority 2 — do this before either.)

**Measured vs calculated check** (new 2026-11-22)
Use the customer's gas (or oil) usage to check the calculated heat loss:
annual or monthly consumption, boiler efficiency, DHW share removed, and
degree days for the location and period, giving an estimated heat loss
coefficient to compare with the calculated one. Show the comparison and the
assumptions; hold both lightly (neither method is the truth). Differentiates
OHL from tools that never test their own accuracy. Later: measured heat
loss from installed systems and air permeability tests (e.g. pulse test).
Shares gas usage inputs with "Running cost from a tariff".

**Commissioning results back into the project** (new 2026-11-22)
Record what the installed system actually does against the design: flow
and return temperatures at known outdoor temperatures, measured room
temperatures, weather compensation settings, and the first winter's COP or
SCOP (from monitoring such as Open Energy Monitor or the manufacturer's
cloud data, typed in or imported). Shown beside the design figures. Closes
the measured-vs-calculated loop and produces case-study evidence from real
jobs. Ties to the commissioning tools suite (tools.openheatloss.com) and the
weather compensation cut-off item.

**Wall-to-ground and basement floors** (new 2026-11-22)
Needed on three projects so far. Current reduced-method version uses
RdSAP-type defaults for basements; proper ground values (walls and floors
below ground level) belong in the full BS EN 12831 mode below. Decide
whether an interim reduced-method version is needed sooner, given how often
it comes up. Follow the verifiability principle: methods a user can check
from affordable public sources (CIBSE DHDG), not standards they won't have
to hand.

**U-value build-up from layers** (new 2026-11-22)
Build an element's U-value from its layers (material, thickness,
conductivity or resistance, surface resistances, bridged layers) using CIBSE
DHDG resistances and method, saved as a named U-value library record (keeps
the "U-value manual override — not implemented" audit trail). MCS accepts a
built-up U-value provided resistances and method comply with CIBSE DHDG.
Reason: since RdSAP values were adopted, U-values are noted by general
composition rather than the real wall build-up, which risks sloppiness.
Prototype in a spreadsheet first, then build. Export the layers in the
calculation-basis export.

**Re-check help text against any later DHDG corrigendum (B25)**
Several screens now cite DHDG-2026-1-COR-001 and the renumbered Tables
2-11 to 2-14 (VentilationSettings, VentilationEditor, migration and code
comments; Summary banner from commit 5). If CIBSE issues a further
corrigendum or a revised edition, re-check every such citation, table number
and help text against it. grep "COR-001" and "Table 2-1" across client/src
and server to find them.

**Report errata to CIBSE (DHDG 2026 corrigendum)**
Found while validating B25 against the corrigendum's worked example:
leakage rate 19.3 vs 28.8 (the B25 validation and our code give 28.8); a reference to
"stage 5" that should be stage 6; 66.3 labelled "leakage factor" where it is
the ventilation factor; and the wording on the direction of the
minimum-leakage comparison. Send to CIBSE as one errata report.

**Full BS EN 12831-1:2017 mode**
Alternative to the CIBSE reduced method, selectable at project level. For new
builds, self-builders, Passivhaus projects. Data model is already ready
(temp_factor, custom_delta_t, ventilation_method column). UI and calculation
changes documented in handover_en12831_full_method_v2.md.

**Ventilation design tool**
Show what mechanical ventilation provision would meet BS EN 12831-1 minimum
rates. Addresses a widely overlooked practice gap in retrofit. High value but
requires careful standards interpretation — park until full EN 12831 mode is
done.

**Weather compensation cut-off temperatures**
Design/commissioning input: outdoor temp at which heating turns on/off.
Companion to the modulation check already in the Summary.

**CIBSE age-band U-value defaults**
"Populate from standard values" button on the U-value library screen. Pre-fills
based on selected age band and construction type. Engineer overrides anything
that doesn't match. RdSAP10 already seeded as construction_library — this is
a UI feature to surface those values during project setup.

## Emitter sizing
- [ ] Per-model EN 442 n-exponent selection — currently fixed at n=1.3 (good default
      for panel radiators). Allow engineer to select exponent from radiator spec or
      enter manually. Relevant range: ~1.1 (UFH/fan coil) to ~1.5 (column radiators).
      Affects derated output calculation at low flow temperatures.
      (2026-11-22: matters more once the flow-temperature comparison exists —
      its low-temperature columns are where a fixed n=1.3 is least accurate,
      especially for column radiators.)

**Emitter sizing — rooms with both UFH and radiators**
Currently the bathroom case (UFH + towel rail) is not handled cleanly.
Parked — low frequency edge case.

**Minimum modulation condition clarification**
Manufacturers quote minimum modulation at varying conditions. Add a note and
optional condition input field to make clear what the modulation check assumes.

**MCS Quality Management System workflow**
Simon has flagged the MCS QMS requirement and the associated document/folder
workflow (currently managed manually outside the app) as a real pain point.
Deliberately not scoped or actioned yet — flagged during the quote/pricing
redesign session (2026-07) and explicitly parked to avoid scope creep into
that work. Worth a dedicated discussion on whether/how OHL could reduce this
admin burden, once the quote and document-generation work has landed — likely
touches document storage (see Cloudflare R2 note below) and possibly the
customer project share feature.

---

## Testing

**SMOKE_TEST.md** — created June 2026. Lives in project root. Run after every
meaningful deploy. Anchored to a 15-room reference project. SMOKE_TEST.md
section 2 is the single source for the expected figures — do not copy them
here (this list drifted out of date once already). Headline figures as of
the 2026-11-11 re-baseline:
- Generator heat loss: 5.17 kW (was 5.32 kW before the Master Bedroom
  thermal bridging change)
- Emitter heat load: 6.98 kW (was 7.13 kW)
- Minimum modulation temperature: 9.9 °C, amber (B27)
- Index circuit and system volume: not re-checked since the load change —
  see SMOKE_TEST.md section 2 † rows

**Reference project drifted silently** (found 2026-11-11)
Testing edits had changed the reference project in both copies: whole-house
MVHR left on from B26 testing (local) and a different Master Bedroom thermal
bridging addition (live). Each produced plausible figures, so nothing flagged
it. Rule now in SMOKE_TEST.md: experiment on a copy, never on the reference
project, and a reference-state check (MVHR off, Master Bedroom bridging
value) added to section 5. Worth considering: a read-only / locked flag on
the reference project, or exporting it as a fixture that the Playwright
suite restores before each run.
(2026-11-22: the Project serialiser in Priority 1 produces that fixture, and
duplicate project makes "experiment on a copy" one click.)

---

**Automate the pre-deploy smoke test** (idea, 2026-11-06)
Extend the B25 Playwright suite (scripts/e2e, scratch DB only) to cover the
reference figures (section 2), save/reload (3), U-value picker (4), pipe
sizing (8, 8A) and the MVHR checks, run before every merge. The post-deploy
check on production then shrinks to reading the section 2 figures plus the
sign-in and security checks done by hand. Reason: after many runs a person
reads what they expect to see; a script does not.

## Storage architecture note

**Cloudflare R2** is the recommended solution for all binary file storage:
- Company logos (for tool header and PDFs)
- Survey photos (on-site photos linked to a project)
- Commissioning photos
- Scanned documents (certificates, datasheets etc.)

R2 is S3-compatible — use `@aws-sdk/client-s3` with a custom endpoint, no
code difference from AWS S3. Free up to 10GB / 1M requests per month with
no egress fees (unlike S3 which charges for downloads). A Railway-hosted app
can talk to R2 directly over HTTPS — no special networking needed.

The `documents` table already exists in the schema. It needs:
- A `storage_url` or `r2_key` column to store the object reference
- An upload endpoint in server.js using the S3 SDK
- Presigned URLs for serving files back (keeps R2 bucket private)

One R2 bucket covers all three use cases. Implement when company details
(logo) becomes a priority — survey/commissioning photos can follow the same
pattern.

---

## Design decisions (rationale recorded)

**Design options: duplicate first, scenarios later; cross-company sharing is read-only** (2026-11-22)
Options a customer asks for (flow temperatures, emitter types, accepted
shortfalls, heat pump location) almost all change the system layer, not the
heat loss. The end state is scenarios inside one project sharing one heat
loss (Priority 3). Duplicate project (Priority 1) is the first step because
it reuses everything that exists today; its known weakness (a fabric
correction in one variant does not reach the others) is accepted and shown
on screen. Cross-company sharing is read-only plus import-a-copy, never
co-editing: it keeps the designer of record clear, avoids concurrent
overwrites, and keeps ownership and billing simple. Edit access exists only
within a company. Sharing, user management and token links use one access
model (project_access, canRead/canEdit).

**Superseded calculation methods — freeze the intermediate, never dual-path**
Established 2026-08 handling the CIBSE DHDG 2026 corrigendum (B25). First
time OHL has had to version a calculation method; it will not be the last
(full EN 12831-1 mode is planned, and standards get revised).

Principle: when a published method is superseded, do NOT keep the old
calculation code alive behind a conditional. Find the intermediate value at
which the old and new methods diverge, freeze it per project, and let the
downstream calculation continue unchanged. The old code is then deleted
entirely.

In this case the divergence point is q50, and because the erroneous tables
were exact multiplicative inverses the frozen value reproduces historic
results exactly. A superseded project becomes indistinguishable in code from
a project with a measured value — no branch, no legacy module, no second
code path to maintain or accidentally regress.

Where a future supersession does NOT have such a clean divergence point, the
same principle still applies in weaker form: freeze the furthest-downstream
value that can be frozen, and prefer storing a number over retaining an
algorithm.

Companion principle on user impact: flag and offer, never silently
recalculate. A design may already be issued to a customer or submitted to
MCS. Preserve the original, state plainly and with a citable reference why it
is superseded, show the consequences of updating BEFORE the user commits, and
let the engineer decide. Do not block export. This extends the existing
pipe-section staleness pattern from "inputs changed" to "the method itself
changed".

Note this is deliberately DIFFERENT from the per-item markup precedent
("existing quotes are never touched or recalculated"). That was a commercial
figure where the old value remained correct. This is a calculation that is
now known to be wrong, so the tool must actively surface it rather than leave
it silently in place — but must still not change it without consent.

**Minimum modulation temperature — two-point line, not W/K (B27)**
The outdoor temperature at which the heat pump reaches minimum output is
taken from the straight line through the two loads the app already
calculates: generator load at Te,design and typical load at Te,ref. This is
consistent by construction with the typical-load figure shown beside it
(if P_min < Q_typical, T_min is always above Te,ref, and vice versa). It is
a display-only check: no stored value or issued document depends on it, so
unlike B25 there is nothing to freeze or offer — the corrected figure simply
replaces the old one. The function lives in calculations.js and is the only
place this is computed.

**Units: one storage unit, convert in exactly one place (B26)**
MVHR efficiency is entered as a percentage (how datasheets quote it) and
stored and calculated as a fraction. The conversion lives only in
client/src/utils/mvhrEfficiency.js; no other code multiplies or divides
efficiency by 100, and the server checks the stored unit (0..1). The reverse
error (typing 0.85 meaning 85 %) is blocked by rejecting 0 < x < 1. Apply the
same rule to any future quantity with a display unit different from its
storage unit.

**Per-item markup, not per-category or blanket — quote pricing model redesign (planned)**
The original quote pricing model (migration 011) used a single blanket
markup_pct applied to every category, with an escape hatch (category_overrides)
for typing in an absolute price when the blanket rate didn't fit. In practice
this was too coarse: markup needs differ by category (e.g. 20% on heat pumps
vs 30% on radiator valves/fittings, which carry higher transaction cost) and
even within a single category, by item (e.g. MCS registration filed under
"labour" needs 0% markup — it's a pass-through fee — while subcontracted
labour on the same job might need a real markup).

Decision: markup lives on the item, not the category or the quote.
- `materials_list_items` gains `markup_pct` (per row, freely editable)
- New `company_category_markup_defaults` table (company_id, category_key,
  default_markup_pct) — Settings-managed, same shape as materials_library —
  pre-fills new items' markup_pct based on category, but doesn't constrain
  what an item is actually saved with
- Category totals in the Quote Summary become pure read-only rollups:
  sum of (unit_cost × quantity × (1 + markup_pct/100)) per category —
  no editable input at the category level anymore
- The old absolute-price override (quotes.category_overrides) becomes
  unnecessary once per-item markup gives sufficient granularity — dropped
  from the UI, though the column itself is left in place (not backfilled,
  not dropped) since it's still read by old quotes' stored totals
- quotes.markup_pct is likewise left in place but unused by new code

Existing quotes are NOT touched or recalculated. materials_list_items.markup_pct
defaults to 0 for pre-existing rows (an honest "no markup recorded" value, not
an invented figure) and old quotes' already-computed totals
(total_ex_vat/total_inc_vat etc. on the quotes table) are untouched — this was
a deliberate choice to avoid any silent change to a quote that may already be
issued or accepted. New markup only applies going forward, to new items or
items explicitly edited after this ships.

UI: MaterialRow's markup_pct field is hidden by default (revealed on hover/
click, same convention as the existing save-to-library/delete icons) but the
row's total always reflects it, with a muted indicator shown when an item's
markup differs from its category's company default — preserves the ability
to scan a category and spot anomalies (e.g. two labour lines with different
treatment) without permanently widening every row.

**Unheated space / party wall delta T — engineer inputs boundary temperature**
Do not auto-derive the boundary temperature from a lookup table by space type.
Requiring the designer to state an assumed adjacent temperature (and own that
assumption) produces better designs than pre-filling it. A tooltip noting
typical values (unheated loft 0–5°C, unheated garage ~5°C, party wall to
unheated dwelling ~10°C) can guide without deciding. Maps cleanly onto
customDeltaT = Ti − Tadjacent. Full EN 12831-1 temp_factor implementation
later replaces this with a derived value.

Principle: automate the tedious parts (lookups, derived values) but keep the
engineer responsible for inputs requiring professional judgement.

**U-value manual override — not implemented**
A freeform override bypassing the library would break the MCS audit trail.
U-values must be anchored to a named library record. The inline "Add U-value"
form (added May 2026) provides the right escape hatch — saves to library with
a name, keeping every value traceable.

**Reference constants in JS files, not database**
Standards reference data (Table 2-11 default air permeability values, 50 Pa conversion factors,
regional reference temperatures, ELEMENT_TYPES etc.) is kept in utils/*.js
rather than the DB because: (1) it's tightly coupled to calculation logic —
changes should be atomic with the code that uses them; (2) Vite bundles it
at build time, no server round trip; (3) version control provides a better
audit trail than ad-hoc DB edits; (4) IDE autocompletion works across the
whole codebase. DB is correct for user-editable data (radiator library,
company U-values, rate cards) and large seeded datasets (RdSAP 244 records).

**Exposed envelope uses gross element area — no window/door subtraction**
CIBSE DHDG 2026 section 2.5.4.2 explicitly requires gross element area for
the exposed envelope calculation. Windows and external doors are NOT subtracted.
The envelope represents total exposed surface through which air leaks. Window/
door subtraction applies only to the fabric U-value calculation in
calculateTransmissionLoss(). This is distinct from the element area used for
heat loss, which does subtract child elements.

**Pipe section staleness — flag and require review, no auto-recalculation**
When heat pump output or design temperatures change, pipe sections are flagged
amber rather than auto-recalculated. A change in flow rate may require a change
in pipe diameter — auto-recalculating silently would hide that. The engineer
must open and re-save each flagged section to confirm pipe diameters are still
appropriate. This is consistent with how MCS-compliant tools handle design
changes: the pipe sizing should be a deliberate design act.

**W/m² outlier threshold — statistical with absolute floor**
Rooms flagged amber in the room-by-room summary if W/m² > max(2× building
mean, 80). The 80 W/m² floor prevents false positives on small rooms in
well-insulated buildings. Threshold is conservative and should be revised based
on user feedback. Typical UK retrofit ranges: pre-1919 solid brick 45–55 W/m²,
1960s cavity 25–40 W/m², well-insulated retrofit 15–25 W/m².

---

## Architecture notes

### Method scope (important for future work)
The current implementation uses the **CIBSE DHDG 2026 reduced method** for
BS EN 12831-1:2017. This is appropriate for:
- Existing domestic UK properties
- Naturally ventilated or MVHR buildings
- All combustion appliances room-sealed
- MCS MIS 3005-D compliant from April 2025

The 0.5 ACH check against MVHR supply/extract rate is **not required** under
this method. MVHR with stated efficiency satisfies the ventilation requirement
without verification against flow rates. This check belongs to the full
EN 12831-1 method only.

### Calculation load types — critical distinction
Three heat loss figures are used throughout the codebase. Using the wrong one
is a recurring source of bugs. See CALCULATIONS.md for full reference.

  EMITTER LOAD   = fabric (design) + ventEmitter (×2 orientation factor)
                   Source: calculateRoomTotal() — used for pipe sizing, emitter sizing
                   Always HIGHER than generator load for naturally ventilated buildings

  GENERATOR LOAD = fabric (design) + ventGeneratorDesign (×1 orientation factor)
                   Source: calculateTransmissionLoss() + ventGeneratorDesign from
                           calculateRoomVentilationEN12831()
                   Used for heat pump selection, W/K coefficient, MCS 031

  TYPICAL LOAD   = fabric (Te,ref) + ventGeneratorTypical
                   Used for modulation check (MCS 5.7.2)

  MIN MODULATION TEMPERATURE = calculateMinModulationTemp() in calculations.js
                   Uses GENERATOR and TYPICAL loads together (two-point line).
                   Summary.jsx and buildHeatLossPayload.js both call it — never
                   recompute inline (B27).

calculateRoomTotal() returns EMITTER load. Do not use for heat pump sizing.

### camelCase requirement for calculation functions
All calculation functions (calculateRoomTotal, calculateTransmissionLoss etc.)
expect camelCase field names as mapped by App.jsx loadProject(). Calling them
on raw DB rows (snake_case) causes silent zero transmission loss because
el.uValue is undefined. Safe: any React component receiving project via props.
Unsafe: raw fetch() responses before loadProject() mapping.

### Materials / quote data model (migration 011; markup model superseded — see Design decisions)
- materials_library: company-scoped reusable item templates
- materials_list_items: job-level child lines, prices copied at time of use
- quote_snapshots: immutable version history, JSONB blob per snapshot
- labour_rate_cards + labour_rate_items: versioned company rate cards
- quotes.markup_pct, category_overrides, rate_card_id: added in migration 011,
  but markup_pct and category_overrides are legacy once the per-item markup
  redesign ships — see "Per-item markup" design decision above. rate_card_id
  remains current/in-use (unrelated to this change).

### Pipe sections data model (migration 010)
Pipe sections are stored in the normalised pipe_sections table, not in a JSON
blob on design_params. The old design_params.pipe_sections JSONB column is
no longer used, but it still exists (as does circuits; see Priority 3,
"Retire design_params.pipe_sections and circuits"). Any code or PDF
generator reading dp.pipe_sections gets stale or empty data. The pipe sizing PDF needs rewriting to use the pipe_sections table.

### normalisePipeSectionBody — snake_case priority rule
In server.js, normalisePipeSectionBody gives snake_case fields priority over
camelCase. This is correct for computed fields (pressure_drop, velocity) where
the fresh calculated value should win. But when sending updates from the editor,
always explicitly set the snake_case field in the payload if the camelCase value
is the one that changed — otherwise the old DB-sourced snake_case value in the
spread wins. See B15 and B16 for examples of this pattern causing bugs.

### Field naming convention
- DB: snake_case
- Server req.body / responses: passes through as-is
- React state / App.jsx: camelCase
- Translation: App.jsx loadProject() maps DB → camelCase
- Any new field: migration → database.js → App.jsx loadProject() → App.jsx save handler
- Any new TABLE holding project data: also add it to the Project serialiser
  (export, duplicate, import) once that exists (2026-11-22)

### Quote → materials relationship
Materials list is internal cost tracking. Quote shows category totals to
client — computed as a rollup of each item's own markup_pct, not a single
category-level or quote-level rate (see "Per-item markup" design decision).
Snapshots capture the full state at a point in time.

---

## Session log

### 2026-11-22 — Roadmap: design options, export, sharing, multi-user (planning only, no code)

- Simon's list for the multi-project (paid) plan: flow-temperature
  scenarios with existing emitters, full export including the U-value
  library, two-way sharing by email, per-project user access, viewing and
  issuing saved quotes, minimum vs chosen room temperatures. Driver: one
  customer's sequence of options (initial → column radiators → panels with
  shortfall → heat pump location) took a long time to rework in OHL.
- Key finding: almost all options change the system layer, not the heat
  loss. Recorded as a Design decision ("Design options: duplicate first,
  scenarios later; cross-company sharing is read-only").
- Added: Flow-temperature comparison (P1), Room temperature comparison with
  the boundary-ΔT trap (P1), Project serialiser / duplicate / JSON (P1),
  Quote versions view and issue (P2), Automatic payment-stage recalculation
  (P2), Save version check (P3), Scenarios inside a project (P3).
- Extended: Calculation basis export (U-value library, leave out customer
  details, JSON companion), User management (per-project roles), Customer
  project share (two-way, read-only plus import-a-copy), Full sub-resource
  ownership verification (merged with the project access model), q50
  default note, n-exponent note, reference fixture note, field naming
  convention.
- Suggested order: flow-temperature comparison → room temperature column →
  serialiser and duplicate → calculation-basis export → quote versions →
  access model → user management → sharing → scenarios.
- Second pass, same session — added: offline survey capture (extends Survey
  load-back, P1); issued design revisions, options summary, running cost
  from a tariff, design completeness checklist, faster input (duplicate
  room/floor, bulk U-value), bay window function, standard kit list per heat
  pump model, review comments on a shared project (all P2); measured vs
  calculated check, commissioning results, wall-to-ground and basement
  floors, U-value build-up from layers (P4). SCOP W/K fix marked as a
  prerequisite for the options summary and running cost.
- Housekeeping, same session: B27 confirmed deployed and moved to Closed;
  2026-11-18 security handover merged (cross-account ownership fixes,
  Part 2 PDF/radiator schedule fixes, migration 029 seed data corrections,
  all deployed); follow-ups added —
  re-check Stelrad K1 600×2000 projects (P1), per-company quote reference
  sequence (P3), SECURITY.md update (P3).

### 2026-11-18 — Cross-account ownership fixes, route review, seed data check

- Part 1 (server.js / database.js) deployed 2026-11-18 evening: radiator
  spec ownership, POST /api/projects auth and client/address ownership,
  address link and client address checks, GET u-values check,
  getCompleteProject anonymous token rule. Orphan-project check: no rows.
- Part 2 (pdf-routes.js, radiatorSchedule.js) and migration 029 built and
  tested on Postgres 16; both deployed (confirmed 2026-11-22).
- Detail in Bug tracker (Closed, November 2026) and
  claude/handover_security_ownership_2026-11-18.md.

### 2026-11-11 — B27 minimum modulation temperature

- User email + screenshot: modulation temperature 7.7 °C shown below Te,ref
  9.9 °C although P_min 1.85 kW < typical load 2.33 kW.
- Cause: original W/K through-zero formula never reconciled with the later
  CIBSE typical-load check; formula duplicated inline in Summary.jsx and
  buildHeatLossPayload.js (screen and PDF both wrong). Took a grep to find —
  not documented anywhere.
- Fix written: calculateMinModulationTemp() in calculations.js (two-point
  line, legacy W/K fallback), both callers switched to it, backwards comment
  removed, calculations.js header updated. Old formula reproduces 7.7 °C;
  new gives ~15 °C. Node-tested, syntax-checked, running on local dev; not
  yet deployed. Deploy checklist under B27.
- Local vs live reference project differed (5.64 vs 5.17 kW, recorded
  5.32 kW). Not code: local had whole-house MVHR left on from B26 testing
  and an older Master Bedroom thermal bridging value; live's Master Bedroom
  bridging had changed since 26 Oct (−155 W fabric). Local corrected to
  match live; SMOKE_TEST.md re-baselined to 5.17 / 6.98 kW, modulation
  9.9 °C amber; reference-state check and "test on a copy" rule added.
- Follow-up logged: SCOP estimator uses the same through-zero W/K line
  (Priority 4).

### 2026-11 — B26 MVHR efficiency deployed

- Scoped from the data on a fresh restore: 3 rooms in 3 projects (25, 370,
  868); 370 latent. No design_params, pipe section or MCS snapshot affected.
- Percent entry with fraction storage; one helper; server backstop; save
  failures reported; dead SAP ventilation files removed.
- Migration 026 rehearsed (gate 21/21, re-runs change nothing, abort path
  tested) and deployed 2026-11-06 evening; stragglers 0/0; 027 unused;
  smoke test passed.
- Claude Code safety: .claude/settings.local.json deny rules for .env and for
  running server.js / migrate.js (see DEVELOPMENT_PRINCIPLES.md section 10).

### 2026-10 — Railway incident, pipe library fix, B25 deployed

- Railway environment-variable disclosure, 2026-10-23: public TCP proxy
  deleted, Postgres password and app secrets rotated. See SECURITY.md.
- Pipe library fix for Free and anonymous users, and the company remap. See
  handover_pipe_library_fix_2026-09-30.md.
- Email and APP_URL fixes (password-reset emails and link).
- B25 deployed 2026-10-26 via migrations 023/025: 178 projects on
  legacy_sap, 10 measured, none estimated.
- New working rules for Claude Code (scratch DB only, branch only, ask-first
  permission mode), now in DEVELOPMENT_PRINCIPLES.md sections 10 and 11.
- B26 opened (MVHR efficiency stored as a percentage).

### 2026-07 — Quote & contract pack generation shipped

**Feature shipped:** full quote/contract PDF pack, one-click generated
from QuoteBuilder.jsx. Built from Simon's actual RECC reference documents
(model quote, contract, warranty, express request form, cancellation
form) plus RECC's own consumer-proposal and performance-information
guidance — used to distinguish what's genuinely mandatory (MCS
Performance Estimate template; the substance of deposit caps,
cancellation rights, itemisation — sourced from Consumer Contracts
Regulations and MCS, not just RECC's Code) from what was simply RECC's
chosen presentation (the dense multi-page format itself, freely
redesignable). Decided early on: since RECC membership status is
uncertain going forward, the tool validates against underlying legal/
scheme rules rather than RECC-branded requirements specifically, so it
stays correct regardless of Simon's future RECC status.

**Schema (migrations 021, 022):**
- companies: quote_cover_letter_template, contract_terms_template,
  cancellation_form_template, express_request_template,
  warranty_template, important_information_template,
  default_job_specification_template
- quotes: advance_trigger, job_specification, installation_estimate,
  subcontractor_disclosure

**Content philosophy, deliberately split by field:**
- Contract terms, cancellation form, express request, warranty: blank
  by default, no seeded content. Trade-body model wording (RECC's
  documents are explicitly copyright-marked) must not be shipped as a
  tool default, and drafting/validating legal wording is outside what
  the tool should do — Simon (and future subscribers) paste their own
  approved wording. A visible placeholder renders in the pack if a
  field is left blank, rather than the section silently vanishing.
- Quote cover letter, important information, default scope of works:
  these ARE seeded with an editable default (same pattern as the
  existing heat-loss cover letter) — they're the tool's own prose or
  Simon's own operational policy, not third-party legal content, so
  there's no copyright concern and a blank field would produce a worse
  starting experience than a sensible, fully-editable draft.

**job_specification pre-fill mechanism:** mirrors the per-item markup
pattern from the previous session exactly — company sets a default in
Settings (default_job_specification_template), new quotes are pre-filled
from it server-side at creation time, then the quote's own copy is
freely edited per job. A "reset to company default" action re-fetches
the CURRENT company default live (not a value frozen at quote-creation
time) — deliberate, since a job's boilerplate may improve across
several quote revisions before it's accepted.

**New PDF generators (server/):** pdf_helpers.py (shared resolve_tokens,
extracted from generate_cover_letter_pdf.py to remove duplication),
generate_quote_cover_letter_pdf.py, generate_quote_pdf.py,
generate_important_information_pdf.py, generate_express_request_pdf.py,
generate_contract_pdf.py, generate_cancellation_form_pdf.py,
generate_warranty_pdf.py. Four "thin" compliance documents (contract,
cancellation, express request, warranty) were deliberately kept as
separate files rather than one shared generator, once it became clear
the express request form needed materially different treatment (see
below) — the moment one diverges for a real reason, a shared generator
stops paying for itself.

**Express request form — distinct treatment by design:** amber header
band + explicit "action required" callout, positioned deliberately in
the pack (see ordering below) — because it's operationally different
from the other compliance documents: it's what lets work start before
the 14-day cancellation period ends, directly affecting real logistics
(kit sitting unused, install dates slipping). Needed to stand out from
day one, not as a future refinement — Simon's own example (bathroom
pump replacement job) made the cost of missing it concrete.

**Quote content, iterated against real use:**
- Removed the full itemised materials list from the customer-facing
  quote after first real test — category rollups only. Matches the
  existing "customer sees category totals, not the internal breakdown"
  principle already stated in the Materials list UI; the line-by-line
  view is Simon's internal document, not something a customer needs.
- Payment Schedule redesigned as an explicit numbered sequence (deposit
  → further advance, triggered by an editable per-quote event — default
  "on receipt of goods on site" — → balance minus BUS grant) rather
  than a flat table, after Simon flagged that the sequence and trigger
  needed to be unambiguous to the customer.
- Scope of Works added as a new quote section — job_specification
  (company-seeded, per-job edited prose) plus installation_estimate and
  subcontractor_disclosure (per-job facts, no sensible default, typed
  fresh each quote, only rendered if present).
- Document order iterated twice from real review: Scope of Works moved
  from mid-financials to before the cost breakdown entirely (a customer
  needs to know what's being done before what it costs — quotes
  conventionally read description-then-price, not the other way round);
  Express Request Form moved from before the quote to after it (signing
  to allow early work should follow seeing the full price, not precede
  it — asks for a decision before the information needed to make it
  existed, in the original ordering).
- Final pack order: quote cover letter → important information → quote
  (Scope of Works → category summary → totals → payment schedule) →
  express request form → MCS performance estimate (if present) →
  contract → cancellation form → warranty.

**Bugs found and fixed via real-world testing (all in this session):**
- Default quote cover letter's BUS grant wording was ambiguous — stated
  the pre-grant total in a way that read as the amount due, when the
  actual amount due (after grant) could be materially different
  (Simon's test case: grant fully covered the total, so £0 was owed,
  but the letter implied the pre-grant figure was payable). Rewritten
  to state cost, grant, and final amount due as three distinct figures
  using the already-present but previously-unused {client_pays} token.
- Address cell in generate_quote_pdf.py's details table was a raw
  string, not a Paragraph — ReportLab doesn't wrap raw strings to
  column width, causing long addresses to overrun into the adjacent
  "Valid for" cell. Fixed by wrapping in a Paragraph with a dedicated
  style, matching the existing convention already used correctly in
  generate_heat_loss_pdf.py's address fields.
- MCS Performance Estimate section in the quote pack showed "N/A" for
  designer, telephone, and email, despite data existing — root cause
  was the mcsPerformanceData object in QuoteBuilder.jsx's
  handleGenerateQuotePack being built from invented/assumed field names
  rather than the actual shape MCS031PerformanceEstimator.jsx's own
  handleExportPDF uses. Took three correction passes to land on the
  confirmed field names (project.location, project.designer,
  project.customerTelephone, project.customerEmail, project.mcsSystem
  Provides/mcsEmitterType with their label-translation ternaries copied
  verbatim rather than reworded) — a direct consequence of writing that
  section originally without having seen either source file, which the
  project's own working-style principles exist to prevent. Documented
  here explicitly so a future similar cross-component data mapping
  isn't attempted from assumption again.
- Customer address was blank in the MCS Performance Estimate section on
  BOTH the quote pack and the standalone MCS 031 export — traced to
  project.customerAddress not existing as a flat field at all (address
  is stored as separate line fields); this was a PRE-EXISTING bug in
  MCS031PerformanceEstimator.jsx's own handleExportPDF, not something
  introduced by the quote pack work, surfaced only because comparison
  testing between the two PDFs made it visible. Fixed in both places —
  QuoteBuilder.jsx now reuses its already-computed propertyAddress;
  MCS031PerformanceEstimator.jsx now joins the address line fields the
  same way.
- Scope of Works section was initially misplaced (landed between the
  category summary and totals due to an ambiguous "insert before
  Totals" instruction) — corrected first to after Totals/before Payment
  Schedule, then relocated again to before the category summary
  entirely per the ordering decision above. Both moves were pure
  relocations of the same block, no logic changes.

**Process note:** several of the fixes above (MCS field names, in
particular) came from repeated guessing rather than reading source
first — worth the reminder that this project's own stated principle
(always see relevant source files before writing code that depends on
their shape) is there specifically to prevent this class of rework.

### 2026-07 — Per-item markup implementation shipped; categories discussion parked

**Feature shipped:**
Per-item markup fully implemented per the design agreed in the prior session
(see Design decisions — "Per-item markup, not per-category or blanket").

- Migration 020: company_category_markup_defaults table (company_id,
  category_key, default_markup_pct, UNIQUE(company_id, category_key));
  materials_list_items.markup_pct column (default 0, not backfilled)
- database.js: new companyCategoryMarkupDefaults object (getForCompany,
  getOne, set — upsert via ON CONFLICT); materialsListItems.create() signature
  changed to (projectId, companyId, data) — looks up company default via
  getOne() when markupPct not explicitly supplied (explicit 0 is respected,
  only undefined/null triggers fallback); materialsListItems.update() takes
  markup_pct directly, no fallback logic (edits never silently revert to
  policy); both import functions (importFromRadiatorSchedule,
  importFromPipeSections) gained companyId parameter, look up the company
  default once per import batch (not per row) and apply it to all imported
  items — deliberate per Simon's instruction that imports (e.g. 10+ radiators)
  should benefit from company policy the same way manual entry does
- server.js: companyId threaded through to materialsListItems.create() and
  both import routes via req.user?.companyId ?? null (anonymous sessions get
  null → 0% markup, no company policy exists for them); two new routes,
  GET/PUT /api/company/markup-defaults(/:categoryKey), requireAuth only
  (anonymous users have no company to manage defaults for)
- api.js: getMarkupDefaults, setMarkupDefault added, matching this file's
  plain fetch().then(r => r.json()) convention (no wrapper abstraction exists
  in this file — confirmed against actual source before writing, not assumed)
- QuoteBuilder.jsx: MaterialRow gained markup_pct field, hover/click reveal
  (matching the existing save-to-library/delete icon convention), muted
  anomaly indicator shown when an item's markup differs from its category's
  company default; QuoteSummary rewritten — blanket markup_pct input and
  CategoryOverrideRow/absolute-override UI removed entirely, category rows
  are now pure read-only rollups (materials total, marked-up total via new
  markedUpSubtotal() helper); quotes.markup_pct and quotes.category_overrides
  DB columns left in place, unused by new code (not dropped — still read by
  any pre-existing quote rows, though none needed backfilling per the
  decision not to touch existing quotes)
- SettingsPage.jsx: markup defaults management nested as a sub-section
  inside the existing Materials Library tab (Simon's call — conceptually
  the same "categories" the tab already manages), not a new top-level tab

Confirmed working and smoke-tested by Simon on local dev machine.

**Bug found and fixed during this session (tooling, not app code):**
migrate.js had no dotenv loading step, unlike server.js which does
`require('dotenv').config(...)` at the top. Running `node server/migrate.js`
directly failed to connect — DATABASE_URL was undefined in that process even
though it's correctly set in .env, because nothing had loaded the .env file
before migrate.js tried to read process.env.DATABASE_URL. Only worked
previously via the Railway deploy command, where Railway injects the env var
directly (dotenv.config() no-ops harmlessly there since there's no local
.env file to find). Fixed by adding the same dotenv line to migrate.js that
server.js already has. Pre-existing gap, not introduced by this session's
work — root cause confirmed before applying the fix rather than adopting the
inline `DATABASE_URL=... node migrate.js` workaround initially suggested,
since that pattern risks someone eventually pasting a production connection
string inline out of habit.

**Design discussion — not actioned, logged for future scoping:**
Editable/hierarchical materials categories raised by Simon after using the
new markup feature (see Priority 1 — "Editable / hierarchical materials
categories"). Deliberately not scoped in this session — identified as a
structurally bigger change than it first appears (categories are currently
a hardcoded closed enum, not a data model concept; hierarchy changes the
shape of every category-grouping operation in the app, not just its source).
Sequencing decided: proceed with quote/contract PDF generation next using
the current fixed category set, rather than let PDF generation design get
blocked on a category model that might still change.

### 2026-07 — Input bug fixes (QuoteBuilder) and markup model design

**Bugs fixed:**
- Materials list row flicker while typing — the debounced-save "saving"
  indicator in MaterialRow was conditionally rendered (mounted/unmounted),
  changing the row's height when it appeared, pushing all content below it
  down and back. Fixed by always rendering the indicator and toggling opacity
  instead of presence, so row height never changes.
- Quote summary category override input mangled typed figures (e.g. typing
  "2000" over "1400.00" produced "2.00") — the input was fully controlled by
  a derived value reformatted to 2dp on every keystroke, fighting cursor
  position while typing. Extracted CategoryOverrideRow with local string
  buffer, committing to parent state on blur/Enter only — matching the
  existing MaterialRow local-state pattern.
- Payment schedule "further advance" figure did not persist at all —
  advance_amount was pure client-side state, never sent to the server and
  never hydrated on load (four-layer rule violation; the column didn't exist
  in the DB at all). Migration 019 adds quotes.advance_amount; PUT
  /api/quotes/:id and QuoteBuilder.jsx load/save updated accordingly.

**Design work (no code yet — see Design decisions above):**
- Quote pricing model redesigned from blanket markup_pct + absolute
  category_overrides to per-item markup_pct on materials_list_items, with
  company-level per-category defaults (new company_category_markup_defaults
  table) as a starting point rather than a constraint. Existing quotes
  explicitly not touched or recalculated.
- Noted but deferred: quotes update handler (PUT /api/quotes/:id) has the
  same hand-rolled payload bug class as the resolved api.updateRoom issue —
  tracked as a Priority 3 audit item, to be done once the per-item markup
  fields land rather than mid-fix.
- Noted but deferred: BUS grant amount/status has no input in the Quote
  Summary UI despite the underlying project fields existing — surfaced while
  diagnosing the advance_amount bug, not yet actioned.
- Noted but deferred: MCS Quality Management System document/folder workflow
  pain point — flagged by Simon, explicitly parked to avoid scope creep into
  the pricing redesign; worth a dedicated session later.
- RECC-specific framing in the pre-send checklist flagged for removal (RECC
  membership not universal, not an MCS requirement going forward) — checks
  themselves retained, just reworded; not yet implemented.
- Quote/contract PDF generation scoping explicitly deferred until the
  per-item markup work lands, since the PDF needs a settled pricing model to
  render against.

### 2026-06 — Customer pack PDF, company details, plan gating

**Features added:**
- Customer pack PDF generation (Generate Customer Pack button in RadiatorSizing.jsx)
  — cover letter + heat loss report + emitter schedule + optional MCS 031/020,
  merged into a single PDF download. Cover letter uses merge tokens populated
  from project/client state at generation time.
- generate_cover_letter_pdf.py — new Python/ReportLab generator matching
  existing report style (colours, fonts, footer)
- merge_pdfs.py — PDF merger with self-installing pypdf fallback
  (pdftk and pikepdf not available on Railway)
- pdf-routes.js — refactored to factory function (requireAuth + companies
  injected); new POST /api/generate-pdf/customer-pack route fetches company
  data server-side using session companyId
- buildHeatLossPayload.js — shared utility in client/src/utils/ so
  RadiatorSizing can build an identical heat loss payload to Summary.jsx
- Company Details settings tab built out — company fields + cover letter
  template textarea with merge token reference panel; migration 018 adds
  cover_letter_template TEXT to companies table
- Customer pack and Generate Customer Pack button gated to pro/beta plan users;
  free/single-project users see a disabled grayed-out button with tooltip

**Bugs fixed during this work:**
- MCS 031/020 snapshots were passed raw to PDF generator — missing project/
  customer info (snapshot only stores calculation outputs, not project fields).
  Fixed: payloads now assembled from live project state + snapshot outputs,
  matching handleExportPDF in each MCS component
- MCS 020 assessment positions live in project.mcsSoundAssessments not in the
  snapshot itself — customer pack now reads from the correct field; inclusion
  guard requires soundPowerLevel > 0 and at least one assessment position

**Infrastructure:**
- Migration 018: cover_letter_template TEXT added to companies via
  addColumnIfMissing (idempotent)
- server.js: pdfRoutes early mount removed; factory mount added after
  requireAuth is defined

### 2026-06 — api.updateRoom audit & buildRoomPayload consolidation

**Foundation work — bug class closed:**
Three separate hand-rolled `api.updateRoom` payload objects consolidated into
calls to the existing `buildRoomPayload` helper. This closes the silent
data-loss bug class where fields added after a handler was written would be
silently dropped on save with no error or crash.

Call sites fixed:
- `updateRoom` handler (pattern 2) — 53 lines of manual field conditionals
  replaced with `buildRoomPayload(room, updates)`. Dead code removed:
  `ventilationFields`, `sapVentilationFields`, `en12831Fields` arrays and
  their associated ternaries were rendered redundant by the spread pattern
  already in `buildRoomPayload`.
- `_recalcRoomFromSegments` (pattern 3) — hand-rolled payload (field-for-field
  identical to `buildRoomPayload`) replaced with
  `buildRoomPayload(room, { volume: newVolume, floorArea: newFloorArea })`.
- `updateRadiatorSchedule` connection type handler (pattern 4, found during
  audit) — consolidated to `buildRoomPayload`. Also fixed a latent bug:
  `infiltrationRate` was defaulting to `|| 0.5` in this handler, inconsistent
  with both the calculation (which uses `?? 0`) and the other handlers.
  Confirmed safe: `infiltrationRate` is not consumed by the EN 12831 path at
  all; `0.5` minimum is a UI warning threshold only, not a calculation floor.

**What "closing the bug class" means here:**
`buildRoomPayload` is now the single authoritative source for the room payload
shape. Adding a new room field now requires updating only `buildRoomPayload`
— all three call sites benefit automatically. Previously, each call site had
to be manually updated, with no safety net if one was missed.

**Schema reference diagram produced:**
Full HTML schema diagram generated showing all tables grouped by functional
area (auth, projects, rooms/fabric, emitters, pipe sizing, quotes) with field
types, PK/FK relationships, and ventilation generation markers (GEN/LEG).
Ventilation layering across three generations now visible at a glance.
Saved locally for reference during ventilation field audit (planned).

**Investigations during session:**
- `infiltrationRate || 0.5` in pattern 4 investigated before removal — confirmed
  dead code. EN 12831 leakage rate computed from envelope data, not stored
  `infiltrationRate`. The `0.5` minimum at `en12831Calculations.js:187` is a
  `minACH` warning check, not a calculation floor.
- `circuits` and `pipe_sections` JSONB columns in `design_params` noted as
  likely migration artifacts (proper normalised tables now exist). To confirm
  and potentially retire in ventilation audit session.

### 2026-06 — Radiator sizing connection factor bug fix

**Bugs fixed:**
- B21: Radiator design output missing connection factor (RadiatorSizing.jsx)
  — rowCalcs designOutput and checkRoomSufficiency radOutput both called
  calculateOutputAtMWAT(effDt50, mwat) without applying the room connection
  type factor. Required ΔT50 target correctly divided by connectionFactor but
  delivered output was underated — BOE rooms could show as sufficient when ~4%
  short. Fixed by multiplying designOutput by connectionFactor in rowCalcs, and
  multiplying calculateOutputAtMWAT result by the room's connection factor in
  checkRoomSufficiency. Column header subtext updated to match.
  Documented in YouTube bugs & resolutions playlist.

---

### 2026-06 — Pipe sizing fixes, envelope bugs, W/m² warning, documentation

**Bugs fixed:**
- B14: Index circuit toggle (PipeSizing.jsx) — snake_case shadowing fix
- B15: Pipe section heat load/flow rate stale after save (PipeSectionEditor.jsx)
  — added flow_rate and heat_load to calculateAndSave explicit overrides;
  added effectiveHeatLoad/effectiveFlowRate derived constants for useWholeProperty
  sections so values always reflect current project state without save/re-open
- B16: Room-connected pipe section staleness not clearing after save
  (PipeSizing.jsx, PipeSectionEditor.jsx) — added key prop to PipeSectionEditor
  mount; useState initialiser now recalculates heatLoad/flowRate from connected
  rooms on open rather than seeding stale stored values
- B17: Exposed envelope not updated after element delete (App.jsx)
- B18: Exposed envelope incorrectly subtracting windows/doors (App.jsx) —
  CIBSE DHDG 2026 s.2.5.4.2 requires gross area; DB fix applied (91 rooms)
- B19: Exposed envelope not updating on element type change (App.jsx)
- B20: construction_library.json missing windows/doors — merged from seed JSON

**Features added:**
- Pipe section staleness detection in PipeSizing.jsx — amber banner, per-section
  badge, PDF export blocked when stale sections exist; detects changes to heat
  pump output, flow/return temps, and room heat losses
- W/m² outlier detection in Summary.jsx — amber row highlight and summary notice
  for rooms > max(2× building mean, 80 W/m²); threshold conservative, to be
  refined from user feedback

**Documentation:**
- CALCULATIONS.md created — reference document for load types, function guide,
  field naming rules, pipe sizing emitter vs generator distinction
- calculations.js — full JSDoc update including load type header and camelCase
  warning on calculateRoomTotal
- pipeMaterialData.js — documented velocity limits, do-not-store rule for
  isVelocityOK/maxVelocity, legacy key remapping, calculateFlowRate usage
- en12831Calculations.js — three-output header block added

**Testing:**
- SMOKE_TEST.md created with 10-section checklist anchored to reference project

**Infrastructure:**
- Beekeeper Studio installed on dev machine (AppImage, ~/Applications/)
- Railway DB connection configured (public TCP proxy for admin access)
- pg_dump snapshot procedure documented in Priority 3 above

### 2026-05 (session 3) — Project Info rework, region selector
- en12831VentilationData.js: default entry added to REGIONAL_REFERENCE_TEMPS
  (annualMean: 10.0, isDefault: true) — distinct from E/W Pennines at 10.0°C
- ProjectInfo.jsx: annualAvgTemp removed; Climate Region + Te,ref moved from
  VentilationSettings into Design Parameters; amber nudge on default 10.0°C
- VentilationSettings.jsx: Reference Temperature section removed
- App.jsx: referenceTemp defaults updated to 10.0 in loadProject and
  createProject; calculation safety fallback left at 10.6

### 2026-05 (session 2) — Login/dashboard fix, inline U-value add, backlog
- App.jsx: handleLogin now gates project auto-load on !hasDashboard;
  setCurrentProject(null) on login for dashboard users (clears anonymous project);
  onAddUValue={addUValueFromCalculator} threaded into RoomList;
  addUValueFromCalculator now returns saved u_value for auto-apply
- ElementEditor.jsx: AddUValueInlineForm component added — opens inline below
  element row, pre-set to element category, saves to library and auto-applies
  the new U-value to the triggering element row
- RoomList.jsx, RoomEditor.jsx: onAddUValue prop threaded through
- BACKLOG.md: design decisions section added

### 2026-05 — Materials list, quote builder, settings
- Migration 011: materials_library, materials_list_items, quote_snapshots,
  labour_rate_cards, labour_rate_items; quotes altered with markup_pct,
  category_overrides, rate_card_id
- database.js: labourRateCards, materialsLibrary, materialsListItems,
  quoteSnapshots objects added
- server.js: all new routes for above; PUT /api/quotes/:id updated
- api.js: all new client-side methods
- QuoteBuilder.jsx: full rewrite — materials list with parent/child structure,
  three pricing modes, import from radiator schedule and pipe sections, quote
  summary with markup and category overrides, snapshot history, RECC checklist
- SettingsPage.jsx: Materials Library tab and Rate Card tab added
- App.jsx: dashboard logout button, survey moved to ProjectInfo tab,
  tab renamed to Materials & Quote, onLaunchSurvey prop
- ProjectInfo.jsx: Survey button inline with Project Information heading

### Earlier sessions (summary)
- B1–B13 resolved; full Postgres migration; auth hardening; anonymous sessions;
  EN 12831/CIBSE reduced method; emitter sizing; pipe sizing (normalised tables);
  system volume; SCOP estimator; MCS031/020; radiator library seeding;
  RdSAP10 U-value library; PDF generation for all outputs; project dashboard;
  password reset; admin page

### 2026-06 — Security hardening & Strict Mode boot fix

**Security fixes:**
- B22: getCompleteProject (database.js) — anonymous sessions now blocked from
  accessing registered projects (company_id !== null check). Closes both
  unauthenticated access and post-logout exposure via persistent anon_token cookie.
- B23: Three address routes in server.js now gated with ownsProject check —
  POST /api/projects/:projectId/addresses, PUT /api/addresses/:id,
  POST /api/projects/:projectId/addresses/link. New getProjectForAddress helper
  in database.js looks up owning project via project_addresses join. GDPR
  obligation — customer addresses are personal data.
- Smoke test section 11 added: access control checks for ownership, auth
  required, rate limiting, CORS, and known remaining gaps.

**Bug fix:**
- B24: useRef bootedRef guard added to App.jsx boot useEffect — prevents
  React Strict Mode double-invocation creating duplicate anonymous projects
  in development. One import change (useRef added), one ref declaration,
  one guard line at the top of useEffect.

**Files changed:**
- server.js — getProjectForAddress imported; ownership checks on 3 address routes
- database.js — getProjectForAddress helper + export; anonymous session block
  in getCompleteProject
- App.jsx — useRef imported; bootedRef guard on boot useEffect

**SECURITY.md updated** — B22 and B23 closed; GET /api/projects/:projectId/u-values
remains as sole tracked open gap (low risk, not personal data).
