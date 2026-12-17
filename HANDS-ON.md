# ARAI hands-on: from a fresh clone to every screen, end to end

A guided lab to do once, at your own pace, on your laptop. Each exercise says what to do, what you should see, and why
it matters. This guide is about using the product; how it is built, step by step with a lab at each step, is in
`docs/implementation-hands-on.md`. It uses only commands from `RUNBOOK.md`, which stays the reference (section numbers are given as RUNBOOK
x.y). Commands are for PowerShell from the repository root; on macOS or Linux use forward slashes.

| | |
|---|---|
| **Time** | About 2 hours. Most of it is waiting: generating the data takes about 40 minutes, scoring a year of snapshots about 10 |
| **You need** | git, [uv](https://docs.astral.sh/uv/), Node.js (to build the UI once), a browser. Docker only for the optional Keycloak exercise |
| **Data** | Everything is simulated. No real customer appears anywhere |

The path: build the data (exercises 1-3), start the product (4), use it as an admin, a reviewer, an approver and a
viewer (5-12), see the fallback (13), clean up and check (14-15). Exercise 16 adds Keycloak.

---

## 1. Set up the code

```powershell
git fetch origin
git checkout main                   # the branch with all the work
uv sync                             # Python 3.12 and every dependency, from uv.lock
cd web; npm install; npm run build; cd ..
uv run arai --help                  # lists generate, snapshot, train, ... local, db-clean
```

**You should see** the list of `arai` commands. **Why:** `uv.lock` pins every library, so your results match the
records byte for byte.

## 2. Generate the synthetic data and reproduce the experiment

Skip to exercise 3 if you copied `data\EXP-20261005-04` from a machine that has it.

```powershell
uv run arai generate --seed 5101 5102 5103 5104 5105 5106 5107 5108 5109 5110 5501 5502 5503 5504 5505 5506 5507 5508 5509 5510 5511
uv run arai train
uv run arai dry-run
uv run arai ablation
uv run arai stress
uv run arai generate --seed 5201 5202 5203 5204 5205
uv run arai select
uv run arai generate --seed 5301 5302 5303 5304 5305
uv run arai test
uv run arai generate --seed 5401
uv run arai publish --demo-world W5401
uv run arai baseline-rehearsal --fresh      # Ctrl+C once it says the run succeeded (needed for exercise 13)
```

**You should see** each world reported with its customers, orders and return lines; `test` reports that the final test
**passed**; `publish` writes the bundles and the report. **Why:** the order is enforced. Training refuses to run once
validation worlds exist, and the test runs once. That is what makes the result trustworthy (RUNBOOK 1.3).

**Look at the data.** Open `data\EXP-20261005-04\artifacts\worlds\W5401\operational\` in Explorer: seven CSV files
(customers, SKUs, reason codes, orders, order lines, returns, return lines) and `manifest.json`. That is exactly what a
retailer would upload. The answers (who is an abuser) live separately in `data\EXP-20261005-04\private\`, which the
product never reads.

**Make a world of your own** and check it the way an upload is checked:

```powershell
uv run arai generate --seed 9001
uv run arai validate data\EXP-20261005-04\artifacts\worlds\W9001\operational
```

**You should see** `"violations": []`. Try breaking it: delete a line from `return_order_line.csv` in a copy of the
folder and validate the copy. It is refused, naming the file and the key.

## 3. A year of monthly snapshots

The demonstration world W5401 is 10,000 customers with a year of history up to 9 Sep 2026. Write the same customers
as they stood on the 9th of each earlier month:

```powershell
uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09
```

**You should see** eleven lines, each followed by `a prefix of the world's own snapshot`. **Why:** a customer keeps
the same identifier in every month, so the product can show their history. The check proves no month invents anything
that the next month contradicts (RUNBOOK 4.1).

## 4. Start the product

```powershell
uv run arai local                   # terminal 1; leave it running. Database, API, worker and UI in one process
```

In a second terminal:

```powershell
curl.exe -s http://127.0.0.1:8000/api/v1/health
```

**You should see** `"scoring_ready":true`, `"promoted_model_ready":true` and `"model_kind":"supervised"`.

## 5. As Admin: register and score a snapshot by hand

Open http://127.0.0.1:8000. The sign-in page lists six people (the development login, RUNBOOK 2.5). Choose **Admin**.

On screen a snapshot is called a **dataset** and its cutoff reads **Data as of**.

1. Go to **Datasets**. The page is three steps: 1 Upload, 2 Score, 3 View results. Under **1. Upload a dataset**,
   drop or choose the eight files of
   `data\EXP-20261005-04\artifacts\worlds\W5401.as-of-2026-06-09\operational` (the manifest and the seven CSVs). The
   **Required files** checklist ticks each one. Click **Validate and register**.
2. Click **Score it now** in the message that follows, or **Score with the active bundle** on the new row under
   **2. Score**. The run appears under **3. View results**; while it runs the page shows its stages (Ingest,
   Features, Detection, Investigation), and a few seconds later the row reads succeeded with its result and a
   **View results** button.
3. Try a broken upload: choose only some of the files and click **Validate and register**. The checklist marks the
   others *missing* and the page answers *Nothing was uploaded.* Nothing is stored.

Now load every other month, plus three review outcomes recorded on the August snapshot (second terminal):

```powershell
uv run --no-sync python scripts\history_demo.py --load      # about 10 minutes; safe to rerun
```

**You should see** twelve datasets of W5401 under **2. Score**, one for each month, and a scored run for each under
**3. View results**. The last line printed reads
`Since the previous snapshot (2026-08-09): 249 in both queues, 35 new, 22 left, 2 decided before`.
**Why:** an admin registers and scores; an admin does not review cases (open any case: no note or decision controls).

## 6. As Ravi: read the Dashboard

**Sign out** (at the foot of the sidebar) and choose **Ravi** (reviewer and approver, the lead in this exercise).

**You should see** the **Dashboard**. The header reads **Data as of** 09 Sep 2026 and **Cases in queue** 284 of 284
budget. Five tiles: Return rate, Refunded, In the review queue (284, 5.0% of ranked customers), Not started, and
Refunded to customers in the queue. Below them: refunds paid by where the customer's review stands, review outcomes
so far, **Risk level** (Critical, High, Medium, Low), **Case progress** and **Patterns in the queue**, then **Start
here** with **Open the review queue**. Open **More** at the foot of the page: **Returns over time** has a **Period**
selector, and the chart follows it; the risk levels do not, because they are as of the dataset. **Returns by channel**
and **Since the previous dataset (09 Aug 2026)** are there too: 249 also in the previous queue, 35 new to the queue,
22 left the queue, 2 closed on an earlier dataset.

Tick **Model detail** at the right of the header. The header now also reads Source W5401, Customers scored 5,676 and
Queue threshold 95.5, and **More** gains two panels: **Measured against benchmark labels** and **Model and
return-rate rule compared**. Leave it ticked for the next exercise. **Why:** the queue is 5% of the customers who can
be ranked, so a team of reviewers can work through it. The rule would send mostly honest heavy returners.

## 7. Cases: the review queue

Open **Cases**. It has four views: **Review queue**, **My cases**, **All customers** and **Linked groups**. In the
review queue four tiles count the cases by progress (Not started, In Review, Escalated, Closed), and the **Level**
chips count them by level: Critical is a customer selected for review who is also in a coordinated group (the screens'
name for a detected ring); High is the rest of the queue.

1. **More filters** → **Model and return-rate rule** → *Selected by the rule, not by the model* (the filter shows
   while Model detail is ticked): customers a plain return-rate rule would have sent, mostly honest heavy returners
   and buyers of defective products.
2. **Clear filters**. **More filters** → **History** → *Decided on an earlier dataset*: W5401-C08645 (confirmed after
   escalation on the August snapshot by Ravi) and W5401-C07084 (cleared by Meera), each back in the September queue
   as a new case.
3. **Show** → *Cleared heavy returners*: people with high return rates the model left out; the **i** on a row gives
   the reason.
4. Clear the filters, search **C08645**, then click **Export this view as CSV**.

**You should see** the CSV open with one row per customer in the current view and no note text. **Why:** filters change
what is shown, never a score or the run's selection.

## 8. A case, start to finish: clear, or escalate and close

1. Still as **Ravi**, filter **Status** → *Not started* and open any case. The case page has the progress steps (Not
   started, In Review, Escalated, Closed), five figures of the customer (Risk score, Return rate, Returned of
   ordered, Refunded, Linked accounts) and five tabs: **Evidence** (what drives the score, the observed patterns, the
   return lines to check and the memo), **Linked accounts** (shared addresses, cards or devices), **History** (every
   monthly dataset this customer appears in), **Notes** and **Returns** (returned against expected, and every return
   line with its reason code and its observation).
2. Note the case id, sign out, and sign in as **Arjun** (reviewer only). Open the same case and click **Start
   review**: the decision panel opens beside the evidence. Choose a reading (*Needs investigation*), keep or rewrite
   the note and click **Start review** in the panel. Then click **Clear or escalate**, write another note (a reason
   chip puts one in) and click **Escalate case**. The progress steps read *Escalated*. Arjun is not offered the
   outcome: *Closing an escalated case needs the approver (lead) role.* On a second case, start the review and click
   **Clear case**: it closes as cleared, with no second person.
3. Sign out and sign in as **Ravi**. The bell in the header shows the escalation, and the review queue shows a band
   **Escalated, awaiting an outcome** with Arjun's case. Open it, click **Record the outcome**, write a note and click
   **Close: confirmed** (or **Close: not confirmed**). The outcome is recorded under Ravi's name, and Arjun's bell
   tells him his case was closed.
4. In the **Review queue**, tick three *Not started* cases, write one note in the bar that appears and click **Start
   review**: all three are started at once, and the **My cases** view lists the cases you hold.

**You should see** each step in **Audit log**, newest first. **Why:** the analyst who reads the evidence decides to
clear or escalate; a lead records what the investigation team found. No action here suspends an account or refunds an order:
the product records the human decision only.

Click **Download case summary** on any case for a printable hand-off.

## 8a. All customers, linked groups, the audit log and your profile

1. In **Cases** open the **All customers** view. Search **C08645** and open the customer. **You should see** the same
   case page as in exercise 8; on the **Returns** tab are returned against expected, orders and returns by month,
   when in the return window this customer returns, the reasons given, the styles returned and every return and order
   line, and on the **Linked accounts** tab the accounts that share identifiers with this one. With Model detail
   ticked the line under the title reads *region, email and phone are not in this dataset* for W5401, which was
   written before those columns existed; a world generated now carries them, and its linked accounts and rings also
   use a shared phone or mailbox (RUNBOOK section 4.2).
2. On the **Linked accounts** tab click **See the group in Cases** (or open the **Linked groups** view of Cases).
   **You should see** the coordinated group drawn: its accounts on a circle, those in the review queue filled, a line
   for each pair sharing identifiers and a heavier line where their claims matched. The list beside it holds every
   group of the run.
3. Open **Audit log**: every review started, clear, escalation and close of this dataset, newest first, with who did
   it.
4. Click **Profile** at the foot of the sidebar: it shows your name, roles, status, when the account was created and
   your last sign-in. On the development login nothing can be edited there; identity belongs to the sign-in.

**Why:** each of these is a different cut of what the run already stored.

## 9. A year of one customer's history

Search **C08645**, open the case and its **History** tab.

**You should see** twelve rows from 9 Oct 2025 to 9 Sep 2026: not ranked in October (one month of history is not enough),
rank 255 in November, selected for review in nine months, closed as confirmed on the August snapshot by Ravi. **Why:** each month is
scored on its own; the review restarts each month, with earlier decisions shown, not carried over.

Then open the October dataset's queue: choose 09 Oct 2025 in the **Data as of** switcher of the header (or
**Datasets** → **3. View results** → **View results** on that run). It is empty and says why: nobody has the three
mature sale lines the model needs yet. Switch back to 09 Sep 2026 afterwards.

## 10. Products / SKU

Open **Products / SKU**. Three tiles count the styles by reading: **Quality issue** (owner: Merchandising),
**Customer-driven** (owner: Returns policy) and **Normal**. Below them a panel sets two styles with similar return
rates and different stories side by side, and the list has every style with its reading, its return rate against
similar styles and its returners in the review queue. Click the **Customer-driven** tile and open a style.

**You should see** a rule-based reading of the style (**Product or customer pattern**) with its supporting and
contradictory signals, its rate against similar styles, the reasons given and who returned it; further sections open
on request: sizes, customer concentration, when in the window, the scores of the returners, the return rate by month,
and the evidence with the SKUs. **Export** downloads the list as CSV. **Why:** coordinated groups target particular
styles; this view finds them from the product side rather than the customer side.

## 11. Analytics (the evaluation)

Open **Analytics**.

**You should see** the result on five untouched simulated test worlds. Of the customers the model sends for review at
the 5% budget, 76.6% are abusers (the page says "labelled as return abuse in the benchmark"), against 21.8% for the
return-rate rule. The page also shows the gate's protected honest groups and what the result depends on, in sections
that open on request (they start open while Model detail is ticked). In the **Benchmark labels** section click
**Reveal benchmark labels** to see the answers for the demonstration world. Per customer they appear only on this
page, never on a case.

## 12. As Priya and as Admin: roles and access

1. Sign in as **Priya** (viewer). Every screen reads, but there is no note, decision, export or scoring control.
2. Sign in as **Admin** and open **People & access**. Everyone who has signed in is listed, with each role and where it
   comes from, plus status, last sign-in and open sessions.
3. Click **Manage** on Arjun's row, then **Disable**; give a reason and confirm. Sign out and try to sign in as
   **Arjun**: refused, *This account is disabled. Ask an administrator.*
4. Sign in as **Admin** again, click **Manage** on Arjun's row and **Enable**, and look at the **Sign-in log** below
   the list: the disable and enable are there with your name and reason.

**Why:** roles come from the identity source (Keycloak groups on a shared deployment). ARAI never edits them, but an
admin can take access away at once (RUNBOOK 2.7).

## 13. The fallback: when no model qualifies

Stop nothing. In a new terminal:

```powershell
uv run arai baseline-rehearsal      # a second instance on port 8011, serving the return-rate rule only
```

Open http://127.0.0.1:8011 and sign in.

**You should see** a banner: *No candidate passed the validation gate. The return-rate ranking is active...* The queue
is the rule's ranking, labelled as such. **Why:** if a model ever fails its gate or its test, the product says so and
falls back honestly instead of pretending. Stop it with Ctrl+C.

## 14. Clean up

```powershell
uv run --no-sync arai db-clean --all --dry-run       # shows what would be removed; nothing happens without --yes
uv run --no-sync arai db-clean --notes --yes         # removes the notes and decisions you made in this lab
```

`--notes` also removes the three August outcomes the demo recorded; run `scripts\history_demo.py` again to put them
back. Stop the instance with Ctrl+C in terminal 1 (RUNBOOK 2.1 and 2.4).

## 15. Check everything

```powershell
uv run --no-sync pytest -q                                    # all passed, about 10 minutes (253 on 26 Nov 2026; not re-run since)
cd web; npm test; npx tsc --noEmit; cd ..                     # "153 passed" (17 Dec 2026)
uvx ruff@0.16.8 check src tests scripts                       # "All checks passed!"
uv run --no-sync python tests\e2e\walkthrough.py              # with the instance up: "N of N checks passed"
```

`tests\e2e\walkthrough.py` was updated to the new navigation on 2026-12-17 but has not been run since, so its count
("71 of 71" before the update) is not confirmed for the new screens.

## 16. Optional: single sign-on with Keycloak

Needs Docker. RUNBOOK 2.6 has the details; the people and passwords are in RUNBOOK "Start here".

```powershell
Copy-Item .env.example .env                          # set POSTGRES_PASSWORD in it (Compose requires it)
docker compose --profile sso up -d keycloak          # http://127.0.0.1:8081; about a minute the first time
$env:AUTH_MODE = "oidc"; $env:OIDC_ISSUER = "http://127.0.0.1:8081/realms/arai"; $env:OIDC_ALLOW_HTTP = "1"
$env:OIDC_CLIENT_ID = "arai"; $env:OIDC_CLIENT_SECRET = "arai-dev-secret"
$env:OIDC_REDIRECT_URI = "http://127.0.0.1:8000/api/v1/auth/callback"
uv run arai local
```

Open http://127.0.0.1:8000 (not `localhost`) and click **Sign in with Keycloak**. Sign in as `asha` with password
`arai-dev` and check that her roles are reviewer and approver. Then remove her from the `arai-approvers` group in the
Keycloak admin console (http://127.0.0.1:8081/admin, `kcadmin` / `kcadmin-dev`), sign out and in again. On an escalated case
**Close: confirmed** is gone: roles are read at every sign-in. Finish with `docker compose --profile sso down`.

This is the first time this setup meets a real Keycloak; if something differs, note the error message.
