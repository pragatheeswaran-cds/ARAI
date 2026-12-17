# Pending items (17 Oct 2026)

> **Update, 17 Dec 2026.** The screens were revamped (`main` at `3306f0e`): one Cases workspace with the views Review
> queue, My cases, All customers and Linked groups, a case page with tabs, Datasets as upload, score, view results,
> and the wording Not started, coordinated group, Customer-driven and dataset on screen. The screen names in the
> notes below are those of their dates. `docs/demo-script.md`, the deck in `docs/demo-deck/`, `README.md`,
> `RUNBOOK.md`, `HANDS-ON.md` and `CONTEXT.md` were revised to the new screens on 17 Dec.
> `tests\e2e\walkthrough.py` was updated to the new navigation on 2026-12-17 but has not been run since, so the
> counts quoted below (71 of 71, 75 of 75) are from before that update. Open from this: run the walkthrough against
> a loaded instance; retake the screenshots under `reports/ui/`. (The hosted deck was updated from `docs/demo-deck/` on 17 Dec 2026.)

> **Update, 22 Nov 2026.** `main` now contains everything listed below as waiting for a merge (item 2.1 is done:
> `deploy-and-snapshots`, which held `year-of-snapshots` and every other branch, was merged into `main` on 21 Nov).
> The latest work, now on `main`: the screens of the Penpot design, the workflow Open, In Review,
> Escalated, Closed, region, email and phone in the data, and links through a phone or a mailbox as evidence (AM-76 to AM-79). 253 Python tests and 30 frontend tests
> pass, and the browser walkthrough passes 71 of 71 (75 of 75 and 32 frontend tests after the analyst view, AM-80). New open items:
>
> | # | Item | Waits on |
> |---|---|---|
> | P1 | Email and phone as ring signals: a shared phone or mailbox as a link in the relationship graph. It changes the features, so it needs a new experiment on new sealed worlds (experiment id, seeds, stated expectation, gate) | Closed 22 Nov (decision E9): an independent review showed the experiment could not test its own question, so the links are shown to analysts as evidence and the model is unchanged (AM-79). Left open: a paired control run, and new model features built on contact links, which would need an exploration and an experiment of their own |
> | P2 | `docs/demo-script.md` | Done 22 Nov: rewritten scene by scene for the new screens and workflow |
> | P3 | Rerun `tests\e2e\walkthrough.py` against a loaded instance | Done 22 Nov: 71 of 71 checks pass on the twelve snapshots of W5401; screenshots in `reports/ui/2026-11-22/`. The fallback check (`tests\e2e\fallback_check.py`, needs the baseline rehearsal instance) was not rerun |
> | P4 | Decided 22 Nov: only the approver role (the lead) closes an escalated case | Done |
> | P5 | Merge `penpot-implementation` into `main` | Done 22 Nov: `main` holds all of it |
> | P6 | Making the model itself use contact links (a paired control run, or new features built on them) | Decided 22 Nov: left as it is. The links stay evidence for the analyst |
> | P7 | Which world the demonstration uses | Decided 22 Nov: W5401 stays. It predates the contact columns, so it shows none; a world generated now shows them (RUNBOOK 4.2) |
> | P8 | Slide deck in `docs/demo-deck/` still shows the earlier screens and the two-person approval story | Decided 22 Nov: left until a presentation is scheduled. 17 Dec: the slides' text and speaker notes in the repository now use the new screens and the clear, escalate, close workflow; the hosted page has not been republished from them |
> | P9 | Update the demonstration VM to the new screens | Done 26 Nov: the VM runs `main` at `d88667e` (contract 3.3.0); W5401 and its twelve snapshots were cleared, loaded and scored again with the three August outcomes (RUNBOOK 8.10, as run). The October release is tag `deployed-aws-2026-10-21` |
> | P15 | Sign in with a user name and a password in place of the list of personas (AM-81, contract 3.4.0): accounts, roles and password hashes kept by ARAI, managed by an admin in People & access | Built 27 Nov; see RUNBOOK 2.8 and 8.5 |
> | P10 | Branches on GitHub whose work `main` contains | Decided 22 Nov: all kept as markers; `main` is the one to use |
> | P11 | Owner sign-off on the acceptance register, and SEL-AC-05 (items 2.3 and 2.4 below) | The owner |
> | P12 | Analyst view (AM-80): a one-line queue row, a case worded for a returns analyst, the model's internals behind the Model detail switch | Done 22 Nov |
> | P13 | From the same analyst's review, not built because the simulation carries no such data: the inspection result and pickup remarks of a returned item; scoring at the time of a return request, at least for claims; customer tenure, payment mode and customer-care history | Roadmap: each needs new columns in the data contract and, where the model reads them, a new experiment |
> | P14 | From the same review, not built: an outcome that produces a recommended action for the returns-policy team; closed cases feeding back into the ranking; a loss figure that counts reverse logistics and unsellable stock instead of refunds paid; the Dashboard's model-and-rule comparison behind the Model detail switch | Roadmap; the last one is a screen change the owner has not asked for |
>
> The rest of this file is the list of 17 Oct 2026, kept as written.

What is still open, who it waits on, and where it is described. The work so far is complete and pushed on branch
`year-of-snapshots`. That branch contains every earlier branch: `ccr-488644ae-esclgi`, `gap3-customer-history`,
`auth-design`, `auth-admin` and `lint-cleanup`. 237 Python tests pass, the browser walkthrough passes 71 of 71 and lint
is clean.

## 1. To try on your laptop

| # | Item | How | Done when |
|---|---|---|---|
| 1.1 | Bring a fresh clone to a working demo | `git checkout year-of-snapshots`, then RUNBOOK "Start here": copy `data\EXP-20261005-04` across or regenerate it from seeds (about 40 minutes), then the year of snapshots and `scripts\history_demo.py --load` | The Overview shows 5,676 scored and 284 in the queue for W5401, and the month-by-month figures match the table in RUNBOOK 4.1 (file hashes in `records/2026-10-16-monthly-snapshots.md`) |
| 1.2 | Keycloak single sign-on against a real Keycloak | RUNBOOK 2.6: `docker compose --profile sso up -d keycloak`, the five `$env:` lines, `uv run arai local`; the users and passwords are in RUNBOOK "Start here" | Signing in as `asha`, `priya` and `admin` gives their roles; a person in no ARAI group is refused; Sign out ends the Keycloak session. Tested so far only against an in-process stand-in, because the container could not download the Keycloak image |
| 1.3 | Rehearse on the presentation machine | RUNBOOK section 5, "Full check before a demonstration" | Also completes acceptance items TEST-AC-04 (scoring time on that machine and the baseline fallback there) and OPS-AC-06 (local rehearsal, and a restore after the data folder moves) |

## 2. Decisions for you

| # | Decision | Options |
|---|---|---|
| 2.1 | How the work reaches `main` | `main` (e84c40f) is about 40 commits behind and has one commit of its own ("Remove dummy.txt..."), so it needs a merge, not a fast-forward. One pull request from `year-of-snapshots` brings in everything. Or merge in steps, branch by branch |
| 2.2 | The empty branch `more-experiments` | Delete it, or name the experiment to run on it |
| 2.3 | SEL-AC-05 in the acceptance register | Keep it PASS (two test-informed experiments on new test worlds, earlier results kept). Or mark it PARTIAL, because no final test has ever failed, so keeping a failed test on record has never been exercised |
| 2.4 | Owner sign-off on the acceptance register | Every row reads "owner sign-off pending" (105 PASS, 7 PARTIAL, 1 NOT_RUN) |

## 3. Experiment and model (longer term)

| # | Item | Where |
|---|---|---|
| 3.1 | The 0.75-0.85 development target stays open until this experiment's gate dry run and results are recorded | `final-spec/DECISIONS.md` AM-45; `records/2026-10-05-status-and-open-decisions.md` |
| 3.2 | A gate leg for honest repeat claimants belongs to the next experiment. It needs a revised experiment contract, new worlds, and untouched validation and test seeds | `final-spec/DECISIONS.md` (open items after AM-44); `records/2026-10-05-status-and-open-decisions.md` |
| 3.3 | The training weights use simulation truth (which delivery failures were genuine). Real data has no such label | `records/2026-10-05-experiment-4.md` section 5 |

## 4. Deployment

| # | Item | Where |
|---|---|---|
| 4.1 | VM smoke checks (OPS-AC-05, the only NOT_RUN item): HTTPS, the shared login's 401, the IP block, a closed public database, plus a Keycloak sign-in, a role refusal and session expiry. Needs a VM to be deployed | `final-spec/components/15-security-deployment-portability.md`; RUNBOOK 3.1 and 2.6 |

## 5. Smaller gaps named in the acceptance register (PARTIAL)

Every criterion of the register, PASS or not, is explained in plain words with its evidence and gap in
[docs/acceptance-register-explained.md](docs/acceptance-register-explained.md).

| Item | What is missing |
|---|---|
| GEN-AC-08 | Coverage and support reports before full generation were produced for the fixture; the current generator revision ran fixtures and training worlds in one batch |
| VAL-AC-01 | Validation fixtures for file encoding and the size limit |
| FEAT-AC-04 | Graph construction has no failure path distinct from an empty graph. This touches `features.py`, which is hash-locked, so it would need a new experiment |
| API-AC-02 | No upload fixture at the real 500,000,000-byte or 2,000,000-row limit (the test lowers the limit) |
| TEST-AC-03 | No integration case for a model-mismatch upload at the size limit |
| TEST-AC-04, OPS-AC-06 | The presentation-machine rehearsal (item 1.3) |

VAL-AC-01, API-AC-02 and TEST-AC-03 can be closed with tests alone. GEN-AC-08 needs the generator's reports rerun on
their own; the generator itself would not change.
