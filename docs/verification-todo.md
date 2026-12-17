# Verification still to do after the UI revamp (17 Dec 2026)

The screens were rebuilt on 17 Dec 2026 (pull requests #10 and #11) and the browser scripts and docs were rewritten
to match (#12, #13). The work was done on a laptop where the Python environment cannot run, so the items below were
**never executed**. Do them on a computer where `uv` and the project's `.venv` are allowed. Commands are PowerShell,
from the repository root, as in `RUNBOOK.md`.

What was checked on 17 Dec: `npx tsc --noEmit` clean, 153 frontend tests, the production build, and a headless
Edge run of every screen at 1366x768 and 390x844 against a stand-in API. Nothing was checked against the real
server, and nobody signed in to the deployed demo to look at the pages.

## 0. Set the computer up (once)

Follow `RUNBOOK.md`, "Start here: a fresh clone on a new machine". In short:

```powershell
git fetch origin; git checkout main; git pull
uv sync
cd web; npm install; npm run build; cd ..
# data: copy data\EXP-20261005-04 from a machine that has it, or generate it (RUNBOOK section 1.3, about 40 minutes)
uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09
uv run arai local                                   # terminal 1, leave it running: http://127.0.0.1:8000
uv run --no-sync python scripts\history_demo.py --load    # terminal 2: registers and scores the snapshots, about 10 minutes
```

Good result: the page opens, the header reads Cases in queue 284 of 284 budget, and the Dashboard tile
"In the review queue" reads 284.

- [ ] Done

## 1. Python tests: get the current count

```powershell
uv run --no-sync pytest -q
```

- Expected: all pass, about 10 minutes. The last recorded count is 253 (26 Nov 2026).
- The revamp changed no Python, so a failure here is not expected to come from it.
- **Record:** the number that passed. Then replace "253 on 26 Nov 2026; not re-run since" in `RUNBOOK.md` (section 5),
  `HANDS-ON.md` (exercise 15), `README.md` and `docs\implementation-hands-on.md` with the new number and date.

- [ ] Run, count recorded: ____
- [ ] Docs updated

## 2. Frontend checks (a repeat, for completeness)

```powershell
cd web; npm test; npx tsc --noEmit; cd ..
```

- Expected: "153 passed"; `tsc` prints nothing.

- [ ] Done

## 3. Browser walkthrough (the main item)

Needs step 0 complete and the server running. Uses Edge, headless. It took about 3 minutes before the rewrite;
with more checks now, allow a little longer.

```powershell
uv run --no-sync python tests\e2e\walkthrough.py
```

- The script was rewritten for the new screens by reading the source, about 119 checks. **Expect some checks to fail
  on the first run because a selector or a text is slightly off**; that is the script, not necessarily the app.
- It prints "N of N checks passed" and writes screenshots and a result file to `reports\ui\<today's date>\`.
- Side effects, as before: each run adds one review note on the top-ranked customer and starts and escalates one
  case that was Not started (as Ravi). Clean up with `uv run arai db-clean` if needed (RUNBOOK 2.4; it does nothing without `--yes`).
- It signs in through the development login (Admin, Ravi, Arjun), so run it against the local instance, not the VM.

For every failing check, decide which it is:

| What you see | Meaning | What to do |
|---|---|---|
| The screenshot shows the right thing, the script looked for the wrong text or element | script slip | fix the selector in `tests\e2e\walkthrough.py` |
| The screenshot shows something wrong or missing | app defect against the real server | note the screen, the step and the screenshot name |
| A check depends on demo data (37 styles, customers W5401-C08645 and C07084, three datasets) | data differs | confirm step 0 loaded everything |

Places the script's author was least sure of (look here first):

1. The `field()` helper that finds a form field by the start of its label text.
2. Tab names matched with their count in the same button (for example "Notes3").
3. Reading hidden help text of a queue row to find "earlier: confirmed / cleared".
4. The "Next: CASE-…" link after a decision, which only appears when the list has a following case.
5. Type-ahead on the "Show" select.

- [ ] Run; result: ____ of ____ passed
- [ ] Script slips fixed and the script re-run clean
- [ ] App defects listed below (or "none")
- [ ] Replace "about 119 checks … not run since" and "N of N" in `RUNBOOK.md` (section 5), `HANDS-ON.md`,
      `docs\implementation-hands-on.md`, `README.md` and `docs\demo-script.md` with the real count and date

App defects found:

- 

## 4. The other browser scripts

```powershell
# stop the baseline rehearsal first: this one starts its own instance on port 8011
uv run --no-sync python tests\e2e\fallback_check.py
uv run --no-sync python tests\e2e\vm_devlogin_check.py
uv run --no-sync python tests\e2e\wireframe_offline_check.py
```

- `fallback_check.py`: its browser steps were rewritten on 17 Dec and never run. The old count was 11 of 11; the
  new count may differ. Treat failures as in step 3.
- `vm_devlogin_check.py` (13 of 13 before) and `wireframe_offline_check.py`: not changed, they do not drive the new
  screens. They should pass as before.

- [ ] fallback_check: ____ of ____
- [ ] vm_devlogin_check: ____ of ____
- [ ] wireframe_offline_check: passed

## 5. Things only a person can check, on the real server

The automated run of 17 Dec used a stand-in API. These were never tried against the real one. Do them on the local
instance from step 0 (or on https://arai-demo.duckdns.org with an admin account, knowing that what you record there
stays in the demo database).

- [ ] **Upload a dataset:** Datasets, drop or choose the eight files of `samples\01-ordinary-300`, "Validate and
      register", "Score it now", wait for the run to succeed, "View results".
- [ ] **A refused upload:** use `samples\05-rejected-orphan-line` (or remove a column from one CSV) and confirm the reasons read as
      sentences that name the file and what to do, not as raw rule codes.
- [ ] **A decision path:** open a case from the Review queue, "Start review", escalate it, then as a lead close it
      as confirmed. The steps, the Notes tab, the sidebar "mine" count, the Audit log and the Dashboard's
      "Review outcomes so far" should all follow.
- [ ] **Back and next:** after the decision, "Next: CASE-…" opens the following case of the same list, and the back
      link returns to the list with its filters.
- [ ] **Bulk action:** select two cases, "Clear cases", confirm; the result sentence names any refused case.
- [ ] **Linked groups:** Cases, Linked groups; a graph node opens that account's case.
- [ ] **Roles:** sign in as a viewer; no upload, score, decision, bulk or export control is shown.
- [ ] **Phone width:** open the Dashboard, the Review queue and a case at about 390px wide.

Known open items from 17 Dec (not defects to re-report):

- In the Review queue, a row with a linked group is three lines tall ("coordinated group" wraps).
- "After the window closed" on a return line is always grey: the server has no pattern that counts such returns.
- The "return lines to check" rule is computed in the browser from each line's facts; the server does not mark lines.

## 6. Screenshots for the docs

`reports\ui\` and the screenshot names quoted in `docs\demo-script.md` show the earlier layout.

- The walkthrough of step 3 writes a new set to `reports\ui\<today's date>\`. Once it passes, that folder is the new
  reference set.
- Fallback, if the walkthrough cannot be made to pass: take them by hand. This needs no Python, only a browser and
  a sign-in on https://arai-demo.duckdns.org (or on the local instance of step 0). Open each screen the demo script
  shows, at a window about 1366 pixels wide, and save the images into `reports\ui\<today's date>\` under the names
  the demo script uses. Looking does not change anything; starting or deciding a case, or uploading, on the live
  demo is recorded in its database.
- [ ] In `docs\demo-script.md`, point the screenshot references at the new folder and file names, and remove the
      "earlier layout" notes.
- [ ] Remove the "retake the screenshots" line from the 17 Dec update in `pendings.md`.

## 7. Hosted demo deck

The "ARAI Demo Deck" page was updated from `docs\demo-deck\` on 17 Dec, but nobody opened it afterwards.

- [ ] Open it, page through the 21 slides and confirm the text fits each slide (several footers and notes got longer).

## 8. When all of the above is done

- [ ] Commit the script fixes, the new `reports\ui\<date>\` folder and the doc count updates on a branch, open a pull
      request into `main`.
- [ ] If any app defect needed a code fix: merge, then release `main` to the VM by `RUNBOOK.md` section 8.10
      (the VM is only ever updated from `main`). The running release is kept as `release/arai-<commit>.tar.gz`; the
      one before the revamp is `arai-c52992c`.
- [ ] Delete this file, or move what is left open into `pendings.md`.
