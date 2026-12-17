# ARAI runbook: start, stop, validate

Commands are for PowerShell, run from the repository root
(the folder you cloned ARAI into), on branch `main`, which contains every earlier branch
(`git fetch origin; git checkout main`). On it the screens are those of the revamp of 17 Dec 2026 (section 4.2: one
Cases workspace, a case page with tabs, Datasets as upload, score, view results), which replaced the screens built
from the Penpot design of 21 Nov 2026 (`records\2026-11-21-penpot-coverage-checklist.md` describes those earlier
screens). The review workflow is that of decisions AM-76 to AM-78; on screen a case reads Not started, In Review,
Escalated or Closed.

The application serves experiment 4 (EXP-20261005-04). Its data, bundles and local database are in
`data\EXP-20261005-04\` (`artifacts`, `private`, `postgres`). The folders `data\artifacts`, `data\private` and
`data\postgres` belong to experiments 1 to 3 and are not used in this state of the branch; to demonstrate
experiment 2 again, check out commit `b157edf` and follow the runbook of that commit.

If `uv` is "not recognized", open a new terminal (it was installed with winget and older terminals do not have
it on PATH yet), or call it by its full path:
`C:\Users\<you>\AppData\Local\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe\uv.exe`.

The demonstration narrative and click-by-click flow are in `docs\demo-script.md`. A guided end-to-end lab, from
generating the data to every screen as each role, is in `HANDS-ON.md`.

## Start here: a fresh clone on a new machine

**What a clone has, and what it does not.** Git holds the code, the specification, the baseline rehearsal fixture
and the development Keycloak realm. It does not hold the experiment's data (`data\` is ignored: the synthetic
worlds, the trained model bundles, the published report and the local database) or your `.env`. So a fresh clone
cannot show anything until the data is there: copy it from a machine that has it, or generate it from the seeds,
which reproduces the same worlds and the same selected model (step 3).

```powershell
# 1. the branch with all the work (main does not have it yet)
git fetch origin
git checkout main

# 2. the environment and the UI (section 1)
uv sync
cd web; npm install; npm run build; cd ..

# 3. the data: EITHER copy the folder data\EXP-20261005-04 from the machine that has it into data\ (then skip to 4),
#    OR generate it from the seeds: the eleven commands of section 1.3, in order (about 40 minutes); after that,
#    also rebuild the rehearsal fixture once, because publishing gives the bundles new ids (section 1.4):
uv run arai baseline-rehearsal --fresh            # Ctrl+C once it says the run succeeded; only for the rehearsal

# 4. W5401 month by month for a year (9 Oct 2025 to 9 Aug 2026; the world itself is 9 Sep 2026), for the
#    customer-history screens (section 4.1); about 3 minutes
uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09

# 5. start the instance (terminal 1; leave it running)
uv run arai local                                  # http://127.0.0.1:8000

# 6. in terminal 2: register and score the twelve monthly snapshots (about 10 minutes), then record the August
#    review outcomes (safe to rerun)
uv run --no-sync python scripts\history_demo.py --load
```

Then open http://127.0.0.1:8000 and choose a person. The header should read Cases in queue 284 of 284 budget and the
Dashboard's tile In the review queue 284; with **Model detail** ticked in the header it also reads Source W5401 and
Customers scored 5,676. To check everything: section 5 ("Full check before a demonstration").

**Who you can sign in as.** Two ways, with the same six people and roles:

| Development login (default on a laptop; no password) | Keycloak development realm (`AUTH_MODE=oidc`, section 2.6) | Roles in ARAI |
|---|---|---|
| Asha, Ravi, Meera | `asha`, `ravi`, `meera`, password `arai-dev` | reviewer, approver |
| Arjun | `arjun`, password `arai-dev` | reviewer |
| Priya | `priya`, password `arai-dev` | viewer |
| Admin | `admin`, password `arai-dev` | admin (registers and scores snapshots, People & access; does not review) |

The Keycloak side, all defined in `deploy\keycloak\arai-realm.json` and `docker-compose.yml`:

| What | Value |
|---|---|
| Start it | `docker compose --profile sso up -d keycloak` (needs Docker and `POSTGRES_PASSWORD` set in `.env`: `Copy-Item .env.example .env`) |
| Realm | `arai`, at http://127.0.0.1:8081/realms/arai |
| Admin console (to add people or change groups) | http://127.0.0.1:8081/admin, user `kcadmin`, password `kcadmin-dev` (`KEYCLOAK_ADMIN_USER`, `KEYCLOAK_ADMIN_PASSWORD` in `.env` change them before the first start) |
| Client ARAI signs in with | `arai`, secret `arai-dev-secret` |
| Groups that give ARAI roles | `arai-viewers`, `arai-reviewers`, `arai-approvers`, `arai-admins` |
| ARAI settings for it | the five `$env:` lines of section 2.6, then `uv run arai local` |

These passwords and the secret are for a rehearsal on one machine only; they are in git on purpose and must never be
used on a shared deployment. Keycloak keeps nothing between restarts here: the realm is imported afresh each start.

## 0. Every command in one place

Every command that manages the environment, with the section that explains it. Run them from the repository root;
add `--no-sync` after `uv run` while an instance is running (section 5).

| Purpose | Command | Section |
|---|---|---|
| **Set up** | | |
| Python environment from the lock | `uv sync` | 1.1 |
| Build the UI (after any change under `web\`) | `cd web; npm install; npm run build; cd ..` | 1.2 |
| UI development server with live reload (API on 8000) | `cd web; npm run dev` (http://127.0.0.1:5173) | 1.2 |
| Regenerate the UI's API types after a contract change | `cd web; npm run api-types; cd ..` | 1.2 |
| Generate the synthetic data and reproduce the experiment from seeds (fresh clone only) | the eleven commands of section 1.3, in order | 1.3 |
| One more synthetic world from a new seed | `uv run arai generate --seed <seed no experiment has used>` | 1.3 |
| Rebuild the rehearsal fixture after bundles changed | `uv run arai baseline-rehearsal --fresh` then commit `rehearsal\baseline` | 1.4 |
| **Start and stop** | | |
| Start the product instance (port 8000) | `uv run arai local` | 2.1 |
| Start it on another port | `uv run arai local --port 8010` | 2.1 |
| Stop it | Ctrl+C; by port: the two lines in 2.1 (`Stop-Process`, then `pg_ctl.exe stop -D .\data\EXP-20261005-04\postgres -m fast`) | 2.1 |
| Start the baseline rehearsal (port 8011) | `uv run arai baseline-rehearsal` | 2.2 |
| Its options | `--port 8012`, `--demo-world W5401`, `--fresh` | 2.2 |
| Stop it | Ctrl+C; by port: the two lines in 2.2 (`Stop-Process`, then `pg_ctl.exe stop -D .\rehearsal\baseline\postgres -m fast`) | 2.2 |
| Both for a demonstration | terminal 1 `uv run arai baseline-rehearsal`, terminal 2 `uv run arai local` | 2.3 |
| Docker Compose up, status, logs | `docker compose up --build -d`; `docker compose ps`; `docker compose logs -f worker` | 3 |
| API and worker against your own PostgreSQL, without Docker | `uv run arai db-migrate`; `uv run arai serve`; `uv run arai worker` (with `DATABASE_URL`) | 3.1 |
| API and worker against Supabase Postgres (database `arai_local_db`) | `$env:DATABASE_URL` from `.env`, then the three commands of 3.1 | 3.2 |
| Docker Compose down, keep or drop the database | `docker compose down`; `docker compose down -v` | 3 |
| **Clean up** | | |
| Look before cleaning | `uv run arai db-clean --all --dry-run` | 2.4 |
| Remove notes, runs or datasets | `uv run arai db-clean --notes --yes`; `--runs --yes`; `--datasets --yes` | 2.4 |
| Everything demo state holds, all worlds or one | `uv run arai db-clean --all --yes`; `--all --world W5401 --yes` | 2.4 |
| The rehearsal's database | `uv run arai db-clean --instance rehearsal --all --yes` | 2.4 |
| Full reset of a stopped instance | `uv run arai db-clean --reset --yes`; `--instance rehearsal --reset --yes` | 2.4 |
| A world with region, email and phone (data contract 1.2) | `uv run arai generate --seed 5601 --customers 10000`, then register and score it | 4.2 |
| **Sign in** | | |
| Sign in on a laptop | the first page of http://127.0.0.1:8000: choose a person of the development login | 2.5 |
| Other people or roles | `$env:AUTH_DEV_USERS = "Asha=reviewer,approver;Kabir=reviewer;Admin=admin"` before `uv run arai local` | 2.5 |
| Sign in from a script or `curl.exe` | `curl.exe -c arai-cookies.txt -X POST .../api/v1/auth/dev-login` with `{"user":"Admin"}`, then the CSRF token on every POST | 2.5 |
| Sign in through Keycloak (single sign-on), rehearse it with the development Keycloak | `AUTH_MODE=oidc` and the `OIDC_*` settings; `docker compose --profile sso up -d keycloak` | 2.6 |
| See who has signed in, disable a person, end their sessions, read the sign-in log (admin) | **People & access** in the navigation | 2.7 |
| **Load data** | | |
| Register and score W5401 in the browser | **Datasets** (as Admin): choose or drop the eight files, Validate and register, Score with the active bundle | 4 |
| The same from the terminal | the two `curl.exe` calls in section 4; or `uv run arai register data\EXP-20261005-04\artifacts\worlds\W5401\operational` | 4 |
| W5401 month by month for a year (the same customers on eleven earlier cutoffs) | `uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09` | 4.1 |
| Only some months (any dates after 10 Sep 2025 and before 9 Sep 2026) | `uv run arai snapshot W5401 --as-of 2026-07-09 2026-08-09` | 4.1 |
| Register and score every snapshot on disk, then record the August review outcomes (instance up) | `uv run --no-sync python scripts\history_demo.py --load` | 4.1 |
| Only the August review outcomes | `uv run --no-sync python scripts\history_demo.py` | 4.1 |
| Validate a snapshot without registering it | `uv run arai validate <folder>` | 5 |
| Export the queue as CSV (any filters of the list; reviewers and above) | queue page **Export this view as CSV**, or `curl.exe -s -b arai-cookies.txt -o queue.csv "http://127.0.0.1:8000/api/v1/runs/<run_id>/customers/export?review_only=true"` after signing in (2.5) | 5 |
| **Check** | | |
| Health of an instance | `curl.exe -s http://127.0.0.1:8000/api/v1/health` (8011 for the rehearsal) | 5 |
| Latest run | `curl.exe -s http://127.0.0.1:8000/api/v1/runs` | 5 |
| Python tests | `uv run --no-sync pytest -q` | 5 |
| Front-end tests and type check | `cd web; npm test; npx tsc --noEmit; cd ..` | 5 |
| Python lint | `uvx ruff@0.16.8 check src tests scripts` | 5 |
| Browser walkthrough (instance up, run scored) | `uv run --no-sync python tests\e2e\walkthrough.py` | 5 |
| Baseline-fallback check (port 8011 free) | `uv run --no-sync python tests\e2e\fallback_check.py` | 5 |
| Specification package | `uv run --no-sync python final-spec\tools\verify_package.py`; after edits `uv run --no-sync python scripts\spec_package.py` | 5 |
| Wireframe opens offline (acceptance OPS-AC-02) | `uv run --no-sync python tests\e2e\wireframe_offline_check.py` | 5 |
| Re-check experiment 4 against its records (read-only, about half a minute) | `uv run --no-sync python scripts\verify_experiment.py` | 7 |
| Linked-account communities on generated worlds (offline diagnostics) | `uv run --no-sync python scripts\community_check.py --seed 5101 5102`; `uv run --no-sync python scripts\community_rule_check.py --world W5201 W5202 W5203 W5204 W5205 W5401` | 7 |
| Package the synthetic data with its truth and guide for sharing | `uv run --no-sync python scripts\package_experiment_data.py --experiment EXP-20261005-04 --guide docs\experiment-4-data-guide.md` | 7 |
| Re-publish the bundles after a code change the run warns about | `uv run --no-sync arai publish --demo-world W5401`, then restart | 6 |

On macOS or Linux the same commands work with forward slashes, `curl` for `curl.exe`, and the `pg_ctl` binary under
`.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/pg_ctl`.

---

There are three ways to bring the application up. The **local** instance and the **baseline rehearsal** are meant
to run together for a demonstration; the Docker Compose stack is the reference runtime and must not run beside the
local instance, because the two would share the `data\EXP-20261005-04\artifacts` folder.

| | Local (the product, recommended for the demo) | Baseline rehearsal (the return-rate rule only) | Docker Compose (reference runtime) |
|---|---|---|---|
| Command | `uv run arai local` | `uv run arai baseline-rehearsal` | `docker compose up --build -d` |
| Needs | uv, Node (only to build the UI once), the experiment artifacts | the same, plus the fixture in `rehearsal\baseline` (in git) | Docker Desktop running |
| Address | http://127.0.0.1:8000 | http://127.0.0.1:8011 | http://localhost:8080 |
| Database | embedded PostgreSQL in `data\EXP-20261005-04\postgres` | embedded PostgreSQL in `rehearsal\baseline\postgres` | `postgres:16` container, volume `pgdata_exp_20261005_04` |
| Artifacts | `data\EXP-20261005-04\artifacts` | `rehearsal\baseline\artifacts` | `data\EXP-20261005-04\artifacts` (mounted) |
| Keeps datasets, runs and notes between restarts | yes | yes | yes, until `down -v` |
| Can run beside | the baseline rehearsal | the local instance | nothing else |

---

## 1. First-time setup (once per machine)

### 1.1 Tools and the Python environment

| Tool | Version this was built and checked with | Pinned in |
|---|---|---|
| uv | 0.11 | (install it once: https://docs.astral.sh/uv/) |
| Python | 3.12, installed by uv | `.python-version`, `pyproject.toml`; every library in `uv.lock` |
| Node.js and npm | Node 22, npm 10 | `web/.nvmrc`; every package in `web/package-lock.json` |
| PostgreSQL | 16 (embedded by `arai local` through pgserver; the `postgres:16` image under Docker) | `uv.lock`, `docker-compose.yml` |
| Keycloak (optional) | 26.0 | `docker-compose.yml`, realm in `deploy/keycloak/arai-realm.json` |

```powershell
uv sync                      # creates .venv from uv.lock (Python 3.12 and every dependency, pinned)
```

What is not in git, and how each is rebuilt: `.venv` (`uv sync`), `web/node_modules` and `web/dist` (`npm install`,
`npm run build`), `data/` (the generator, section 1.3, from seeds and the tracked configuration in `final-spec/`), the
rehearsal's database and registered datasets (rebuilt on its first start), and `.env` (copy `.env.example`; every
setting the code reads is listed there with its default). `code/synthetic-data/` is a teammate's separate repository;
nothing here reads it.

### 1.2 Build the UI

```powershell
cd web
npm install
npm run build                # builds the UI into web\dist; both local instances serve it from there
cd ..
```

Rebuild the UI (`npm run build`) only after changing something under `web\`. Without `web\dist` the instances
start as API only and say so.

While changing the UI, a development server reloads on every save and forwards `/api` to the instance on port 8000
(`$env:ARAI_API = "http://127.0.0.1:8010"` first to use another one):

```powershell
cd web
npm run dev                  # http://127.0.0.1:5173; Ctrl+C stops it
npm run api-types            # after a change to final-spec\contracts\openapi.yaml: regenerates src\api-types.ts
cd ..
```

### 1.3 The experiment artifacts

Both local instances read the experiment's artifacts from `data\EXP-20261005-04\artifacts`: the worlds (the
demonstration world W5401 among them), the model and baseline bundles, and the published experiment report. They
are not in git. On this machine they already exist. On a fresh clone, either copy the `data` folder across or
reproduce it from the seeds with the offline pipeline in `README.md` (about 40 minutes; it reproduces the selected
model and the final test exactly, with new bundle ids).

To generate the synthetic data and reproduce the experiment on a fresh clone, run these in order (a
10,000-customer world takes about 15 seconds; the whole sequence about 40 minutes). The order is enforced:
training and the dry run refuse to run once validation worlds exist, selection needs the dry run, and the test
runs once.

```powershell
uv run arai generate --seed 5101 5102 5103 5104 5105 5106 5107 5108 5109 5110 5501 5502 5503 5504 5505 5506 5507 5508 5509 5510 5511   # training and stress worlds
uv run arai train                     # freeze features, fit nine candidates and two references
uv run arai dry-run                   # gate dry run and calibration check, before any validation world
uv run arai ablation                  # what the result depends on (training worlds; can run at any point)
uv run arai stress                    # the frozen models on the stress worlds; diagnostic
uv run arai generate --seed 5201 5202 5203 5204 5205   # validation worlds
uv run arai select                    # apply the gate, freeze the selection
uv run arai generate --seed 5301 5302 5303 5304 5305   # test worlds
uv run arai test                      # the final test: runs once
uv run arai generate --seed 5401      # demonstration world W5401
uv run arai publish --demo-world W5401   # bundles, active pointer, published experiment report
```

Every command uses the experiment named in `final-spec\contracts\experiment.yaml` and its data folder. A world's
seed and the commit reproduce it byte for byte. One more world for your own exploration takes a seed no experiment
has used (the command refuses the seeds of earlier experiments). A seed outside the contract gives 1,000 customers;
`--customers 10000` gives the full size and names the world with it (`W9001N10000`):

```powershell
uv run arai generate --seed 9001                         # about 3 seconds; writes data\EXP-20261005-04\artifacts\worlds\W9001
uv run arai validate data\EXP-20261005-04\artifacts\worlds\W9001\operational   # "violations": [] and exit code 0, or nonzero if rejected
uv run arai generate --seed 9001 --customers 10000       # the same simulator at full size, as W9001N10000
```

Register it like any snapshot (section 4) to see it in the workbench.

The earlier monthly snapshots of W5401 used by the history screens are written by `arai snapshot` (section 4.1).
`docs\demo-dataset.md` gives the steps for the demonstration dataset alone, from these commands to the loaded Dashboard.

Check that they are there:

```powershell
Get-ChildItem data\EXP-20261005-04\artifacts                      # active, bundles, experiments, worlds (and datasets once registered)
Get-ChildItem data\EXP-20261005-04\artifacts\worlds\W5401\operational   # manifest.json and seven .csv files
```

### 1.4 The baseline rehearsal fixture

`rehearsal\baseline\artifacts` is in git: the baseline bundle, the published report rewritten as if no candidate
had passed the gate, and the active pointer (its README explains each file). Nothing to do on a clone. If the
experiment's bundles were regenerated on this machine (the pipeline in `README.md` gives new bundle ids), rebuild
the fixture once so it carries the current baseline bundle, and commit the result:

```powershell
uv run arai baseline-rehearsal --fresh      # rebuilds the fixture and starts the instance; Ctrl+C once it says the run succeeded
git status rehearsal\baseline                # commit the changed fixture if bundles/, experiments/ or active/ changed
```

`--fresh` also empties the rehearsal's own database and registered snapshot (section 2.4); it never touches
`data\`.

---

## 2. Local: start, stop, restart

### 2.1 The product instance (port 8000)

**Start**

```powershell
uv run arai local
```

It prints `ARAI local rehearsal on http://127.0.0.1:8000` and is ready in about 10 seconds. Leave the terminal
open: the server runs until you stop it. This one process is the database, the API, the scoring worker and the
UI. To use another port: `uv run arai local --port 8010`.

On an empty database (first start on a machine, or after a clean-up in section 2.4) register and score the demonstration world
once (section 4). Afterwards the header reads Cases in queue 284 and, with Model detail ticked, Source W5401 and
Customers scored 5,676.

**Stop**

Press **Ctrl+C** in the terminal where it is running. That also stops the embedded PostgreSQL.

If the terminal is gone, or the server was started in the background, stop it by port and then stop the database
it left behind:

```powershell
# 1. stop the server listening on port 8000
$c = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($c) { Stop-Process -Id $c.OwningProcess -Force }

# 2. stop the embedded PostgreSQL if it is still running
.\.venv\Lib\site-packages\pgserver\pginstall\bin\pg_ctl.exe stop -D .\data\EXP-20261005-04\postgres -m fast
```

`pg_ctl` answers `server stopped`, or says no server is running, which is also fine.

**Restart**

Stop, then start. Runs, their results and review notes are kept in the database (`data\EXP-20261005-04\postgres`);
registered snapshots and model bundles are kept as files in `data\EXP-20261005-04\artifacts`.

If a scoring run was in progress when the server stopped, it shows as **interrupted** after the restart and
publishes nothing. Use **Retry** on its row under "3. View results" of the **Datasets** page. A run you cancelled yourself shows as **cancelled**
and offers no retry.

### 2.2 The baseline rehearsal instance (port 8011)

A second instance that serves the return-rate rule only, the way the product behaves when no model has passed the
gate: the banner says so, the score column becomes a return-rate percentile, and the comparison views disappear.
It is the demo's optional cold open (`docs\demo-script.md`, section 1d) and can run beside the product instance.

**Start**

```powershell
uv run arai baseline-rehearsal
```

It prints `ARAI baseline rehearsal (return-rate rule only) on http://127.0.0.1:8011`. On the first start on a
machine it registers W5401 (read from `data\EXP-20261005-04\artifacts\worlds`, like the product instance) and scores
it with the rule, about 20 seconds; the log then says `scoring W5401 with the return-rate rule`. Later starts say
`W5401 is already scored here` and are ready at once. Nothing is shared with the product instance: the fixture is
`rehearsal\baseline\artifacts`, the database `rehearsal\baseline\postgres`.

Options: `--port 8012` for another port, `--demo-world W5401` for another world from the artifacts, `--fresh` to
rebuild the fixture from the current bundles and start with an empty database.

**Check**

```powershell
curl.exe -s http://127.0.0.1:8011/api/v1/health
# {"alive":true,"scoring_ready":true,"promoted_model_ready":false,"model_kind":"baseline_fallback", ...}
curl.exe -s http://127.0.0.1:8011/api/v1/runs       # the latest run should be "succeeded" with "model_kind":"baseline_fallback"
```

Then open http://127.0.0.1:8011: the banner reads that no candidate passed the validation gate and the return-rate
ranking is active, and the queue shows 284 names ranked by a return-rate percentile.

**Stop**

Press **Ctrl+C** in its terminal. By port, if the terminal is gone:

```powershell
$c = Get-NetTCPConnection -LocalPort 8011 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($c) { Stop-Process -Id $c.OwningProcess -Force }
.\.venv\Lib\site-packages\pgserver\pginstall\bin\pg_ctl.exe stop -D .\rehearsal\baseline\postgres -m fast
```

### 2.3 Running both for a demonstration

Two terminals, in this order:

```powershell
# terminal 1
uv run arai baseline-rehearsal          # wait for "W5401 is already scored here" or for the run to succeed

# terminal 2
uv run arai local                       # wait for the health line in section 5
```

Open http://127.0.0.1:8011 in one browser tab and http://127.0.0.1:8000 in another. The demo script starts on the
8011 tab (cold open, ninety seconds) and switches to 8000 for the rest. Sign in on the 8000 tab (development login,
section 2.5) before the audience arrives. Stop both with Ctrl+C in each terminal; the order does not matter.

If only one terminal is available, start the rehearsal in the background and the product in the foreground; stop
the rehearsal by port afterwards (section 2.2):

```powershell
Start-Process -NoNewWindow uv -ArgumentList "run arai baseline-rehearsal"
uv run arai local
```

### 2.4 Clean the demo database

`arai db-clean` removes demo state from either embedded database and leaves the models, the active pointer and the
experiment report alone. It does nothing without `--yes`; with `--dry-run` (or without `--yes`) it only reports what
it would remove. It may run while the instance is up: the pages show the change on their next load.

```powershell
uv run arai db-clean --notes --dry-run                 # what the product instance holds, and what --notes would remove
uv run arai db-clean --notes --yes                     # remove every review note (the walkthrough's notes among them)
uv run arai db-clean --runs --yes                      # remove runs with their results and memos, and the notes written under them
uv run arai db-clean --datasets --yes                  # remove registered datasets no run refers to, with their files
uv run arai db-clean --all --yes                       # notes, runs and datasets: the product instance as on first start
uv run arai db-clean --all --world W5401 --yes         # the same, for one world only
uv run arai db-clean --instance rehearsal --runs --yes # the baseline rehearsal's database instead (it re-scores on its next start)
```

After `--runs` or `--all` on the product instance, register and score the demonstration world again (section 4); the
rehearsal does that by itself on start.

**Full reset** (the database folder and the registered snapshots are deleted; the instance must be stopped):

```powershell
uv run arai db-clean --reset --yes                      # product instance: data\EXP-20261005-04\postgres and ...\artifacts\datasets
uv run arai db-clean --instance rehearsal --reset --yes # rehearsal: rehearsal\baseline\postgres and ...\artifacts\datasets
uv run arai baseline-rehearsal --fresh                  # rehearsal reset plus a rebuilt fixture, in one step
```

The next start rebuilds an empty database. Nothing under `data\EXP-20261005-04\artifacts` except `datasets` is
touched by any of these: bundles, worlds and the experiment report stay.

### 2.5 Signing in (development login)

Since API contract 1.16.0 (decision AM-69, `docs/design/authentication-and-roles.md`) every page and API call needs a
signed-in person; only `/api/v1/health` stays open. On a laptop the instance uses the **development login**: the
first page lists the people below, and choosing one signs in. Every note and decision is recorded under that person,
and the cases a person has open, the notifications and the audit log all go by the signed-in person, not a typed name.

| Person | Roles | May |
|---|---|---|
| Asha, Ravi, Meera | reviewer, approver (lead) | read, export, write notes, open, clear and escalate cases, close an escalated case with its outcome |
| Arjun | reviewer | read, export, write notes, open, clear and escalate cases |
| Priya | viewer | read every screen |
| Admin | admin | read, export, register and delete snapshots, start and cancel runs (no reviewing) |

- **Session:** signed out after 60 minutes without a request, and after 10 hours in any case; **Sign out** is at the top
  right. Change with `SESSION_IDLE_MINUTES` and `SESSION_MAX_HOURS`.
- **Other people or roles:** `AUTH_DEV_USERS="Asha=reviewer,approver;Kabir=reviewer;Admin=admin"` before `uv run arai local`.
- **Shared deployments** (`APP_PROFILE=vm`) refuse the development login and use Keycloak single sign-on
  (`AUTH_MODE=oidc`, section 2.6).
- **Scripts and `curl.exe`** sign in through the same login and send the session's CSRF token on every POST and DELETE:

```powershell
$me = curl.exe -s -c arai-cookies.txt -X POST http://127.0.0.1:8000/api/v1/auth/dev-login -H "content-type: application/json" `
  -d '{\"user\":\"Admin\"}' | ConvertFrom-Json
curl.exe -s -b arai-cookies.txt http://127.0.0.1:8000/api/v1/me                         # who is signed in
# every POST and DELETE: -b arai-cookies.txt -H "X-CSRF-Token: $($me.csrf_token)"
```

Reviews written before sign-in existed keep their typed name and show **unverified name**; nothing is rewritten.

### 2.6 Single sign-on with Keycloak

Since API contract 1.17.0 (decision AM-70) ARAI signs people in through Keycloak when `AUTH_MODE=oidc` (the default on
the vm profile). The server does the whole sign-in: the browser is sent to Keycloak, comes back with a one-time code,
and the server exchanges it for an ID token, checks that token against the realm's published keys, and gives the
browser ARAI's own session cookie (the same session as section 2.5: 60 minutes idle, 10 hours at most). Roles come
from the person's **Keycloak groups**, read again at every sign-in:

| Keycloak group | ARAI role |
|---|---|
| `arai-viewers` | viewer |
| `arai-reviewers` | reviewer |
| `arai-approvers` | approver |
| `arai-admins` | admin |

Someone in none of these groups is refused with a message saying so. `ARAI_BOOTSTRAP_ADMINS=you@example.org` makes the
listed e-mail addresses admin before any group exists.

**Settings** (environment variables, also in `.env.example`):

| Variable | Example | Meaning |
|---|---|---|
| `AUTH_MODE` | `oidc` | single sign-on (empty: dev on local, oidc on vm) |
| `OIDC_ISSUER` | `https://keycloak.example.org/realms/arai` | the realm; must be https unless `OIDC_ALLOW_HTTP=1` |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | `arai`, (from Keycloak) | the confidential client ARAI signs in with |
| `OIDC_REDIRECT_URI` | `https://arai.example.org/api/v1/auth/callback` | registered on the client in Keycloak |
| `AUTH_ROLE_MAP` | `arai-viewers=viewer,...` | group to role, the table above by default |
| `AUTH_ROLE_CLAIM` | `groups` | the token claim holding the groups |
| `OIDC_API_AUDIENCE` | `arai-api` | the audience a script's bearer token must carry |
| `ARAI_BOOTSTRAP_ADMINS` | `you@example.org` | admin without a group |

The instance refuses to start in `oidc` mode when the issuer, client id, client secret or redirect address is missing.

**Setting up Keycloak:** a realm `arai`; a confidential OpenID Connect client `arai` with standard flow, PKCE method
S256 and the redirect address above; a *Group Membership* mapper on the client with token claim name `groups` and
"Full group path" off; an *Audience* mapper adding `arai-api` to access tokens; the four groups. Multi-factor
authentication, password rules and lockout are Keycloak's realm settings. `deploy/keycloak/arai-realm.json` is a
complete example of this realm.

**Rehearsing on a laptop with the development Keycloak.** The Compose profile `sso` starts Keycloak 26 on
http://127.0.0.1:8081 with that realm: six people with the same roles as section 2.5 (`asha`, `ravi`, `meera`,
`arjun`, `priya`, `admin`; password `arai-dev` for all) and the client secret `arai-dev-secret`. These credentials
are for this local rehearsal only. Needs Docker and `POSTGRES_PASSWORD` set in `.env` (Compose reads it for every
service); only Keycloak is started.

```powershell
docker compose --profile sso up -d keycloak       # first start takes about a minute; http://127.0.0.1:8081
$env:AUTH_MODE = "oidc"; $env:OIDC_ISSUER = "http://127.0.0.1:8081/realms/arai"; $env:OIDC_ALLOW_HTTP = "1"
$env:OIDC_CLIENT_ID = "arai"; $env:OIDC_CLIENT_SECRET = "arai-dev-secret"
$env:OIDC_REDIRECT_URI = "http://127.0.0.1:8000/api/v1/auth/callback"
uv run arai local                                  # open http://127.0.0.1:8000 and choose "Sign in with Keycloak"
docker compose --profile sso down                  # afterwards; the realm is imported afresh at the next start
```

Open ARAI at `127.0.0.1:8000` (not `localhost`), so the address matches the redirect address. **Sign out** ends the
ARAI session and the Keycloak session, then returns to the sign-in page.

**Scripts** send a Keycloak access token instead of a cookie; no CSRF token is needed. The token must be meant for
`arai-api` and the person must be in an ARAI group. With the development realm (its client allows the password grant
for scripts; a company realm would use a service account or a device sign-in instead):

```powershell
$t = (curl.exe -s -X POST http://127.0.0.1:8081/realms/arai/protocol/openid-connect/token `
  -d grant_type=password -d client_id=arai -d client_secret=arai-dev-secret -d username=admin -d password=arai-dev `
  -d scope=openid | ConvertFrom-Json).access_token
curl.exe -s -H "Authorization: Bearer $t" http://127.0.0.1:8000/api/v1/me
```

On the vm profile a bearer request is checked by ARAI itself; there is no shared login in front of it (AM-75).

### 2.7 People & access (admins)

Since API contract 2.0.0 (decision AM-71) an admin sees **People & access** in the navigation (sign in as Admin on a
laptop). It lists everyone who has signed in, each role with where it comes from (Keycloak group, bootstrap admin or
the development list), status, last sign-in, last activity and open sessions. **Roles are not edited here**: they come
from Keycloak groups (or `AUTH_DEV_USERS` on a laptop) and are read at every sign-in. The exception is an instance with
accounts and passwords (section 2.8), where the admin adds people, sets their roles and gives new passwords here.

| Action | What it does |
|---|---|
| **Manage** | The one button on a person's row; it opens "Manage <name>" with the actions below. |
| **Disable** | Ends every session of the person now, stops their bearer tokens and refuses their next sign-in. Use it when someone leaves or a laptop is lost. An admin cannot disable themselves. |
| **Enable** | Lets a disabled person sign in again; the sessions ended by the disable stay ended. |
| **End sessions** | Signs the person out everywhere now; they may sign in again, with their roles read afresh. Use it after changing someone's Keycloak groups so the change applies at once. |

Each action asks first and takes an optional reason. Below the list is the **sign-in log**: sign-ins, sign-outs,
ended sessions, refused requests, exports, role changes and these admin actions, newest first, filtered by kind and
person. The same is available to scripts as `GET /api/v1/admin/users` and `GET /api/v1/admin/auth-events`.

Contract 2.0.0 also removed two typed-name fields that 1.16.0 already ignored: a review that still sends
`reviewer_name`, or a queue request with `exclude_reviewer`, now gets a 422 that names the field (use the signed-in
session, and `exclude_mine=true`).

### 2.8 Signing in with accounts and passwords (no Keycloak)

Since API contract 3.4.0 (decision AM-81) an instance can sign people in with a user name and a password that ARAI
keeps itself. Use it where Keycloak is not available and people should still sign in as themselves; the demonstration
VM runs this way (section 8.5). The sign-in page shows a user name and a password field and no list of people.

```powershell
# a laptop: three accounts; the initial password (12 characters or more) is the admin's, for the first sign-in only
$env:AUTH_MODE = "password"
$env:AUTH_PASSWORD_USERS = "Admin=admin;Asha=reviewer,approver;Priya=viewer"
$env:AUTH_INITIAL_PASSWORD = "<an initial password>"
uv run arai local                                  # open http://127.0.0.1:8000, sign in as Admin, choose your own password
```

Then, as Admin, open People & access and give Asha and Priya a password each (**Manage** on the row, **New password**); each of them chooses
their own at the first sign-in.

| What | How |
|---|---|
| The first accounts | `AUTH_PASSWORD_USERS` (the format of `AUTH_DEV_USERS`) with `AUTH_INITIAL_PASSWORD`. They are created at start **only when they do not exist yet**; a restart never resets a password or a role. The initial password opens **only the accounts with the admin role**, and the admin must replace it at the first sign-in; the other accounts cannot sign in until an admin gives each a password. A persona of the development login with the same name becomes the account and keeps its notes and decisions |
| Add a person | People & access, **Add a person**: user name, the name shown on notes, roles, a first password. Pass the password on; the person must choose their own at the first sign-in |
| A forgotten password, or a locked account | People & access, **Manage** on the person's row, **New password**. Their sessions end, the lock is lifted, and they choose their own again at the next sign-in |
| Change roles | People & access, **Manage**, **Roles**. In force at the person's next request. An admin cannot take the admin role from their own account, and one active admin always remains |
| Change your own password | **Profile** (at the foot of the sidebar), **Change password**: the current one, then the new one twice. Your other sessions are signed out |
| Rules for a password | 12 to 200 characters, not containing the account's name, different from the current one. No composition rule |
| Wrong passwords | The same answer for a name without an account and a wrong password. Ten wrong passwords in a row lock the name for five minutes (also from the Change password form, which then signs that session out). Anyone can cause such a lock by guessing; it passes by itself, and **New password** lifts it at once |
| Sessions from before | A session of the development login is not served once the instance signs in with passwords: everyone signs in again |
| The admin's password is lost and nobody else is admin | Add a new name with the admin role to `AUTH_PASSWORD_USERS` and restart: it is created with `AUTH_INITIAL_PASSWORD`. Sign in with it (it must choose its own password first), give the old account a new password, then disable the new account. The last active admin can be neither disabled nor demoted |

Only a salted hash of each password is stored; a password is never shown again, logged or sent back. There is no
e-mail reset, no self-registration and no second factor: an admin passes passwords on. A script signs in the same way
(`POST /api/v1/auth/password-login` with `{"username": ..., "password": ...}`, then the session cookie and the
`X-CSRF-Token` of the answer); `scripts\history_demo.py` reads each person's password from `ARAI_PASSWORD_<NAME>`.

---

## 3. Docker Compose: start, stop

Stop the local server first (section 2.1); the baseline rehearsal may keep running, it shares nothing with Compose.

```powershell
Copy-Item .env.example .env        # once; then set POSTGRES_PASSWORD in .env
docker compose up --build -d       # start in the background
docker compose ps                  # db, api, worker, web should be "Up"
docker compose logs -f worker      # follow the scoring worker (Ctrl+C stops following, not the stack)
```

Open http://localhost:8080.

```powershell
docker compose down                # stop; the database volume is kept
docker compose down -v             # stop and delete the database (datasets, runs, notes)
```

The Compose stack has its own database, so the demonstration world must be registered and scored in it
separately (section 4, using port 8080).

### 3.1 API and worker against your own PostgreSQL (no Docker)

For a server with PostgreSQL already installed. `arai local` does all of this in one process with an embedded
database; these commands keep the parts separate, as the Compose stack does. Set the environment first (the full
list is in `.env.example`):

```powershell
$env:DATABASE_URL = "postgresql://arai:<password>@127.0.0.1:5432/arai"
$env:ARTIFACT_ROOT = "data\EXP-20261005-04\artifacts"    # the default already
uv run arai db-migrate                  # applies the schema; "applied: nothing new" when it is current
uv run arai serve --port 8000           # the API only (terminal 1); --with-worker also runs the worker in it
uv run arai worker                      # the single scoring worker (terminal 2)
```

`arai serve` serves the API, not the UI: put `web\dist` behind a web server that forwards `/api` (as
`deploy\nginx.conf` does), or use `npm run dev` (section 1.2). On a shared server set `APP_PROFILE=vm` and
single sign-on (section 2.6).

### 3.2 API and worker against Supabase Postgres (no Docker)

Section 3.1 with the database on Supabase instead of a server of your own. ARAI gets a database of its own on the
project, `arai_local_db`, so it never touches the project's `postgres` database or the tables other applications
keep there. The `postgres` role of a Supabase project may create databases. Done once on 18 October 2026 for
project `ndrkejdmaiisdtttsdky`; a new project needs steps 1 and 2 again.

Supabase offers two connection strings (Dashboard, Project Settings, Database). Use the **direct** one,
`db.<project-ref>.supabase.co:5432`: the **pooler** (`*.pooler.supabase.com`) only serves the `postgres`
database, not `arai_local_db`. The direct host resolves to an IPv6 address only; from a network without IPv6
(an AWS VM by default) enable the project's IPv4 add-on, or keep ARAI's tables in the `postgres` database and
use the pooler.

```powershell
# 1. once per project: create the database (no psql needed; the environment has psycopg)
$env:DATABASE_URL = "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres?sslmode=require"
uv run python -c "import os,psycopg; c=psycopg.connect(os.environ['DATABASE_URL'], autocommit=True); c.execute('create database arai_local_db'); print('created')"

# 2. once per machine: put the string in .env (gitignored; never commit it), pointing at the new database.
#    URL-encode special characters in the password: $ is %24, @ is %40, # is %23, ! may stay.
#    DATABASE_URL=postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/arai_local_db?sslmode=require

# 3. every terminal: the commands read the environment, not .env, so export it first
$env:DATABASE_URL = (Get-Content .env | Where-Object { $_ -like 'DATABASE_URL=*' }) -replace '^DATABASE_URL=', ''

# 4. as in 3.1
uv run arai db-migrate                  # first time: applied: ['0001_initial', ... '0013_single_sign_on']; later: nothing new
uv run arai serve --port 8000           # terminal 1; --with-worker also runs the worker in it
uv run arai worker                      # terminal 2
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health   # alive, scoring_ready and promoted_model_ready: True
```

Stop with Ctrl+C in each terminal; there is no embedded PostgreSQL to stop. If a terminal is gone, stop the server
by port with the first two lines of section 2.1 and skip the `pg_ctl` line. Runs, results and notes live on
Supabase; `arai db-clean` works against it through the same `DATABASE_URL`.

---

## 4. Load and score the demonstration world

Only needed on an empty database of the product instance; the baseline rehearsal registers and scores the world by itself.

**In the browser:** sign in as Admin (uploading and scoring need the admin role) and open **Datasets**. Under
"1. Upload a dataset" drop or choose the eight files in
`data\EXP-20261005-04\artifacts\worlds\W5401\operational` (`manifest.json` and the seven `.csv` files; the checklist
"Required files" ticks each one), press **Validate and register**, then **Score it now**, or **Score with the active
bundle** on the dataset's row under "2. Score". Scoring 10,000 customers takes about 12
seconds; the page updates by itself, and **View results** on the run's row under "3. View results" opens its review
queue. Smaller snapshots for trying the flow by hand, including a snapshot pair and a
rejected one, are under `samples\` (`samples\README.md`).

**From the terminal** (same thing through the API, signed in as Admin as in section 2.5; change the port to 8080 for
Docker):

```powershell
$me = curl.exe -s -c arai-cookies.txt -X POST http://127.0.0.1:8000/api/v1/auth/dev-login -H "content-type: application/json" `
  -d '{\"user\":\"Admin\"}' | ConvertFrom-Json
$d = "data\EXP-20261005-04\artifacts\worlds\W5401\operational"
curl.exe -s -b arai-cookies.txt -H "X-CSRF-Token: $($me.csrf_token)" -X POST http://127.0.0.1:8000/api/v1/datasets `
  -F "manifest=<$d\manifest.json" `
  -F "customer_master=@$d\customer_master.csv" -F "sku_master=@$d\sku_master.csv" `
  -F "reason_code=@$d\reason_code.csv" -F "sales_order=@$d\sales_order.csv" `
  -F "sales_order_line=@$d\sales_order_line.csv" -F "return_order=@$d\return_order.csv" `
  -F "return_order_line=@$d\return_order_line.csv"

# use the dataset_id from the answer; the key can be any text you have not used for this dataset before
curl.exe -s -b arai-cookies.txt -H "X-CSRF-Token: $($me.csrf_token)" -X POST http://127.0.0.1:8000/api/v1/runs -H "content-type: application/json" `
  -d '{\"dataset_id\":\"ds-27bd9b52167d935eaf7a\",\"idempotency_key\":\"demo-1\"}'
```

### 4.1 Earlier monthly snapshots of W5401 (customer history)

A world is one population of customers; each upload of it is a **snapshot** at its cutoff, and a customer keeps the
same identifier in every snapshot (decision AM-68). Registering W5401 again with another cutoff therefore adds a
snapshot of the same world instead of being refused, and the queue, the case and the Dashboard show each customer's
history across the snapshots. Different worlds are never linked.

**On a laptop, from this branch** (everything below is regenerated, nothing is copied from another machine; rehearsed
on an empty database: same numbers, about two minutes):

```powershell
# 0. the branch, its environment and its UI (see "Start here" at the top)
git fetch origin; git checkout main; git pull
uv sync
cd web; npm install; npm run build; cd ..

# 1. write W5401 as it stood on the 9th of each month from October 2025 to August 2026 (10 to 18 seconds each). Needs
#    W5401 itself on disk (data\EXP-20261005-04\artifacts\worlds\W5401, as section 1.3 generates it). The command
#    replays the generator for seed 5401, so nothing is copied; it checks each snapshot is a prefix of your W5401,
#    and stops (removing that snapshot) if it is not. Rerunning it changes nothing that is already right.
uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09

# 2. start the instance (terminal 1); the database moves to schema version 11 by itself on the first start
uv run arai local

# 3. in terminal 2: register and score every snapshot of W5401 on disk (the ones already registered or scored are
#    skipped; about a minute each), then record the three August review outcomes. Safe to run again.
uv run --no-sync python scripts\history_demo.py --load
```

The last line it prints must read `Since the previous snapshot (2026-08-09): 249 in both queues, 35 new, 22 left,
2 decided before`. To confirm that your snapshot files are byte for byte the ones this branch was built with, compare
two hashes (every file of every month is in `records/2026-10-16-monthly-snapshots.md`):

```powershell
Get-FileHash data\EXP-20261005-04\artifacts\worlds\W5401.as-of-2026-07-09\operational\customer_master.csv   # BD1D31D933D73B34...
Get-FileHash data\EXP-20261005-04\artifacts\worlds\W5401.as-of-2026-08-09\operational\customer_master.csv   # 372D98CD2CAF3E63...
```

Step 3 by hand instead: register and score each folder as in section 4 (browser or `curl.exe`), using
`worlds\W5401.as-of-2026-07-09\operational` and `worlds\W5401.as-of-2026-08-09\operational`, then run
`uv run --no-sync python scripts\history_demo.py` without `--load`.

The order does not matter: the workspace always opens on the newest run of the latest snapshot (9 September).
Expected, month by month (customers in the snapshot / eligible, that is ranked / selected for review):

| 9 Oct 25 | 9 Nov | 9 Dec | 9 Jan 26 | 9 Feb | 9 Mar | 9 Apr | 9 May | 9 Jun | 9 Jul | 9 Aug | 9 Sep |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 6,210 / 0 / 0 | 6,585 / 621 / 32 | 6,953 / 2,467 / 124 | 7,319 / 3,210 / 161 | 7,709 / 3,670 / 184 | 8,067 / 3,955 / 198 | 8,447 / 4,272 / 214 | 8,802 / 4,555 / 228 | 9,152 / 4,840 / 242 | 9,502 / 5,119 / 256 | 9,791 / 5,408 / 271 | 10,000 / 5,676 / 284 |

In October nobody is ranked yet: after one month of history no customer has the three mature sale lines the model
needs, and the queue says so. The case's History tab lists every month. On the September Dashboard, under **More** at
the foot of the page, a panel **Since the previous dataset (09 Aug 2026)** reading 249 also in the previous queue, 35
new to the queue, 22 left the queue, 2 closed on an earlier dataset (on screen a snapshot is a dataset, and its
cutoff reads "Data as of"). The review workflow runs per snapshot: a case decided in August is a new case in September, with
the August decision shown on it. `db-clean --all --world W5401` removes every snapshot's runs and notes together.

---

### 4.2 The screens, the workflow and the new data columns

**Screens** (as revamped on 17 Dec 2026). The sidebar lists Dashboard, Cases, Products / SKU, Analytics (the
evaluation), Datasets, Audit log and, for an admin, People & access; at its foot are the signed-in person, **Profile**
and **Sign out**. The header has the **Data as of** switcher (the scored snapshots of the world, called datasets on
screen), the run strip (Cases in queue, Scored), the **Model detail** tick box and the notification bell. Cases has
four views: Review queue, My cases, All customers and Linked groups; the earlier Risk Queue, Investigations, Customers
and Network Graph pages are these views, and their addresses redirect to them. A case opens on its own page (the
progress steps, five figures of the customer, and the tabs Evidence, Linked accounts, History, Notes, Returns).
Datasets is three steps on one page: 1 Upload, 2 Score, 3 View results. **Model detail** adds what an analyst reads:
run and bundle identifiers, points behind the score, the threshold slider, the return-rate rule's rank in the queue
and the comparison with the rule on the Dashboard; it is off until ticked and remembered by the browser. On screen a
ring is a "coordinated group".

**Workflow.** A case is Not started, In Review, Escalated or Closed. A reviewer presses **Start review**, then
**Clear or escalate**, which opens the decision panel beside the evidence with **Clear case** and **Escalate case**;
a person with the approver role (the lead) presses **Record the outcome** and **Close: confirmed** or **Close: not
confirmed** on an escalated case. Every action needs a note. In the Review queue a reviewer can tick several cases and
**Start review**, **Clear cases** or **Escalate cases** with one note. Reviews written under the earlier approve and
reject workflow stay readable.

**Runs scored before this branch.** Daily trends, channels, categories and the per-style aggregates are stored when a
snapshot is scored. A run scored earlier shows the dashboard's counts and a note that the trends are missing. Score
the snapshot again (Datasets, **Score again**, or the `curl.exe` call of section 4) to fill
them; the earlier run and its notes stay. Schema versions 14 and 15 are applied when the instance starts.

**Region, email and phone.** `customer_master` has three optional columns since data contract 1.2 (AM-78). The worlds
of experiment 4 on disk were written before them and stay valid; their customers show none. A world generated now
carries them:

```powershell
uv run arai generate --seed 5601 --customers 10000     # a new world W5601N10000 (a seed no experiment uses), about 20 seconds
uv run arai register data\EXP-20261005-04\artifacts\worlds\W5601N10000\operational
```

Score it from **Datasets**; the All customers view of Cases then shows each customer's email, phone and region under
the case, the case page shows them under its title, and the search finds a customer by ID, email or phone. Every email is at example.com and every phone number starts with 5, which no
Indian mobile number does. None of the three is a model input.

**Links through a phone or a mailbox.** On a snapshot that carries contact details, the linked accounts, the groups,
the rings (coordinated groups on screen) and the Linked groups view also use a shared phone number and a shared mailbox: any two shared identifier types
out of five (address, device, payment method, phone, mailbox) link two accounts, so a shared phone alone links nobody
and every link the three order identifiers gave is kept. This is evidence for the analyst only (decision AM-79). The
model still reads the three order identifiers, so scores, ranks and the selection are the same with or without the
contact columns; what can change is that a selected customer whose group becomes a ring is shown Critical. An
experiment that would have put these links into the model was reviewed before any world existed and withdrawn,
because the links change one model input for about ten customers in ten thousand
(`records\2026-11-22-contact-links-design-review.md`).

## 5. Validate that it is working

### Quick check (30 seconds)

```powershell
curl.exe -s http://127.0.0.1:8000/api/v1/health
```

Expected:

```json
{"alive":true,"scoring_ready":true,"promoted_model_ready":true,"model_kind":"supervised","queue_depth":0,"worker_seconds_since_seen":1.2}
```

| You see | Meaning |
|---|---|
| no answer | the server is not running |
| `scoring_ready: false` | no valid model bundle, or the worker has stopped: restart; if it persists run `uv run arai publish --demo-world W5401` |
| `promoted_model_ready: false`, `model_kind: baseline_fallback` | only the return-rate baseline is active; the UI shows a banner saying why |
| `worker_seconds_since_seen` is `null` or keeps growing while `queue_depth` is above 0 | no scoring worker is running: restart (local), or `docker compose restart worker` |

```powershell
curl.exe -s http://127.0.0.1:8000/api/v1/runs       # the latest run should be "succeeded"
```

Then open http://127.0.0.1:8000, sign in (section 2.5, for example as Ravi): the header should read Data as of 09 Sep 2026 and Cases in queue 284 (with
Model detail ticked: Source W5401, Customers scored 5,676), and with the snapshots of section 4.1 the Dashboard has,
under More, the panel comparing it with 9 August.

### Full check before a demonstration

Run these in order. Each line says what a good result looks like.

```powershell
# 1. Python tests. They start their own temporary PostgreSQL; the running server is not touched.
uv run --no-sync pytest -q                          # all passed, about 10 minutes (the count was 253 on 26 Nov 2026; not re-run since)

# 2. Front-end tests and type check
cd web; npm test; npx tsc --noEmit; cd ..            # "153 passed" (17 Dec 2026); tsc prints nothing

#    Python lint (rules in pyproject.toml; the version is pinned here because each ruff release changes its default rules)
uvx ruff@0.16.8 check src tests scripts              # "All checks passed!"

# 3. Browser walkthrough of the running application (needs the server up with W5401 and its snapshots of section 4.1
#    scored; uses Edge, headless; it signs in as Admin, Ravi and Arjun through the development login)
uv run --no-sync python tests\e2e\walkthrough.py     # "N of N checks passed" (see the note below)

# 4. Baseline-fallback check (starts its own temporary instance on port 8011: stop the baseline rehearsal first)
uv run --no-sync python tests\e2e\fallback_check.py  # "11 of 11 checks passed"

# 5. The demonstration VM's sign-in path (AM-74): starts its own API on port 8010 against DATABASE_URL (or the .env line)
#    on the vm profile with the development login, and walks through the open health route, the personas and the refusals
uv run --no-sync python tests\e2e\vm_devlogin_check.py  # "13 of 13 checks passed"
```

Use `uv run --no-sync` while the server is running: plain `uv run` may try to refresh the environment and fail
with "file is being used by another process".

`tests\e2e\walkthrough.py` was updated to the new navigation on 2026-12-17 but has not been run since; the count it
prints ("71 of 71" before that update) and the behaviour described next are therefore unconfirmed for the new screens.

The walkthrough writes one review note on the top-ranked customer each time it runs (as Ravi), and starts and escalates
the first case still Not started, as Ravi; so each run leaves one more case escalated. Notes are append only, so they accumulate; that is expected. The fallback check
scores W2001 where that world exists and W5401 otherwise (or the world named on its command line).

Screenshots and results from steps 3 to 5 are written to `reports\ui\<today's date>\`.

### Validate data

```powershell
# an operational snapshot against the data contract; exit code 0 and "accepted": true mean it passed
uv run --no-sync arai validate data\EXP-20261005-04\artifacts\worlds\W5401\operational
```

Uploading through the UI or the API runs the same validation; a snapshot that fails is rejected whole and the
answer lists each broken rule.

### Validate the specification package

```powershell
uv run --no-sync python final-spec\tools\verify_package.py     # "result": "PASS"
```

After editing anything under `final-spec\`, rebuild its register and hashes first:
`uv run --no-sync python scripts\spec_package.py`.

### Validate the model results

The numbers are frozen records, not something to re-run:

- `data\EXP-20261005-04\artifacts\experiments\EXP-20261005-04\selection.json`: selected model and
  `final_test_status`.
- `data\EXP-20261005-04\artifacts\experiments\EXP-20261005-04\reports\`: `dry_run.json`, `validation.json`,
  `test.json`, `ablation.json` and `stress.json`.
- The same figures are on the **Analytics** (Evaluation) page and in `records\2026-10-05-experiment-4.md`.
- The records of experiments 1 to 3 are closed and stay in `data\artifacts\experiments\`; the offline steps
  refuse to run for an experiment of an earlier contract.

**Do not run `arai train`, `arai dry-run`, `arai select` or `arai test` again for this experiment.** The code
refuses most of these, and the final test is designed to run exactly once. Do not regenerate worlds 5201-5205
or 5301-5305, and never a world of an earlier experiment (the command refuses those seeds).

---

## 6. When something goes wrong

| Symptom | Likely cause | What to do |
|---|---|---|
| `uv` not recognized | terminal opened before uv was installed | new terminal, or the full path at the top |
| "port 8000 already in use" / address in use | a server is still running | stop it by port (section 2.1) |
| "port 8011 already in use" | a baseline rehearsal or the fallback check is still running | stop it by port (section 2.2), or start with `--port 8012` |
| The rehearsal says `model_not_ready` or the health shows `scoring_ready: false` on port 8011 | the fixture names a bundle that is not in `rehearsal\baseline\artifacts\bundles` | `uv run arai baseline-rehearsal --fresh`, then commit the rebuilt fixture |
| The rehearsal starts but its log shows no `scoring W5401` line and the queue stays empty | `data\EXP-20261005-04\artifacts\worlds\W5401` is missing, so the world could not be registered | restore the artifacts (section 1.3), then start again |
| "file is being used by another process" from `uv run` | the server holds the environment | add `--no-sync`, or stop the server first |
| UI opens but says the API cannot be reached | server stopped | start it (section 2.1 or 2.2) |
| A run shows **failed / output_missing** | it was scored by an earlier version and its result files were deleted before they were loaded into the database | press **Retry**; it creates a new run with the same dataset and model |
| A run shows **interrupted** | the server stopped while scoring | press **Retry** |
| A run carries a warning that scores or inputs are outside training | the snapshot differs from the training worlds | expected for unusual data; treat percentiles and the review list with caution |
| A run warns that the scoring code differs from the published bundle | code changed after `arai publish` | `uv run --no-sync arai publish --demo-world W5401`, restart, score again |
| `arai publish` says the feature code no longer reproduces the training features | `features.py` changed in a way that changes values | restore the code, or train a new experiment on fresh seeds |
| Banner: baseline only, on port 8000 | no promoted model is active | `uv run --no-sync arai publish --demo-world W5401`, then restart (on port 8011 the banner is the point) |
| Analytics page is empty after `arai publish` | the report is loaded into the database when the worker starts | restart (local), or `docker compose restart worker` |
| `web/dist is missing` at start | UI not built | `cd web; npm install; npm run build` |
| Docker: `POSTGRES_PASSWORD is missing a value` | no `.env` | copy `.env.example` to `.env` and set it |
| `DATABASE_URL is not set` from `arai db-migrate`, `serve` or `worker` | the commands read the environment, not `.env` | export it first (section 3.2, step 3) |
| Supabase: `could not translate host name` or a connection timeout to `db.<project-ref>.supabase.co` | the direct host is IPv6 only and this network has no IPv6 | the IPv4 add-on, or the pooler with the `postgres` database (section 3.2) |
| Walkthrough or fallback check fails on "msedge" | Microsoft Edge not installed | install Edge, or set `ARAI_BROWSER` to a Chromium executable (both scripts read it) |

Server logs are in the terminal where `arai local` or `arai baseline-rehearsal` runs (or `docker compose logs api worker`). Every error the
API returns carries a `request_id`; search the log for it.

What the log holds, one line each, as `time LEVEL logger key=value ...`:

| Logger | Lines |
|---|---|
| `arai.api` | start and stop; every request that changed something or was refused (`request_id`, method, route, status, `duration_ms`, user id, `error_code`); datasets registered, rejected and deleted; runs queued and cancelled; reviews recorded; exports with their row count; the active bundle when its state changes |
| `arai.auth` | every event of the sign-in log (sign-in, sign-out, refusal, role change, admin action), a refusal as a warning |
| `arai.worker` | start and stop; each run claimed, each stage with the time elapsed, and how it ended |
| `arai.memo`, `arai.ingest`, `arai.store`, `arai.oidc` | memo counts with the reasons for unavailable ones; files loaded at start; migrations applied; Keycloak metadata and keys read |

`LOG_LEVEL` (`DEBUG`, `INFO`, `WARNING`, `ERROR`; default `INFO`) sets how much is written; `DEBUG` adds a line for every
successful read. No line holds a note, a password or a token. A route is written as its template
(`/api/v1/runs/{run_id}/customers/{customer_id}`) and a person as their user id; the only lines that name something are
the accounts created at the first start and the customer whose memo failed with an error.

The UI logs to the browser console (F12): warnings and errors on a built UI, everything under `npm run dev`. Each failed
request is a line with the same `request_id` the server logged. To see every request on a running instance, run
`localStorage.setItem("arai.logLevel", "debug")` in the console and reload; `removeItem` puts it back.

---

## 7. Offline checks and sharing the synthetic data

None of these needs a running instance; each reads the experiment's data folder and changes nothing in it.

```powershell
# Re-check experiment 4 against its records: hashes, seeds, the order of events, the final test re-scored
# (docs\experiment-4-verification-guide.md says what each check means)
uv run --no-sync python scripts\verify_experiment.py                  # every check, about half a minute
uv run --no-sync python scripts\verify_experiment.py --no-recompute   # without re-scoring the test worlds

# Linked-account communities (rings and households) on generated worlds: the community-kind checks of
# records\2026-10-15-community-kind-check.md and records\2026-10-16-community-kind-rule-revision.md
uv run --no-sync python scripts\community_check.py --seed 5101 5102
uv run --no-sync python scripts\community_rule_check.py --world W5201 W5202 W5203 W5204 W5205 W5401

# Package the synthetic data, its truth, its configuration and the guide as zip archives under
# data\exports\<experiment>\ (not in git), after checking every file against the hashes recorded at generation
uv run --no-sync python scripts\package_experiment_data.py --experiment EXP-20261005-04 --guide docs\experiment-4-data-guide.md
```

The exploration scripts of experiment 4 (`scripts\exploration\`) are explained, with their commands, in
`docs\experiment-4-verification-guide.md`.

## 8. AWS demonstration VM (Phase 4)

Design and decisions: `docs/design/aws-deployment.md` (section 2.9 is the variant that is built; decision row AM-72).
Account 819717422656, region ap-south-1, worked from the IAM user `arai-admin` through `aws login` (never root).
Claude Code runs the same steps through the AWS MCP tools; the commands are here so a person can do it by hand.

### 8.1 What exists

| Piece | Where | Made by |
|---|---|---|
| EC2 instance `arai-demo` (t3.small: the Free plan allows only Free Tier eligible types; Ubuntu 24.04, 16 GB root, 30 GB `/data` volume, no SSH, SSM only; always on until mid January 2027, then stopped between sessions) | CloudFormation stack `arai-demo` | `deploy/aws/stack.yaml` |
| S3 bucket `arai-819717422656-ap-south-1` (release, seed data, backups, evidence) | same stack | same |
| Instance role `arai-demo-instance` (SSM, that bucket, `/arai/*` parameters); security group `arai-demo-web` (80, 443) | same stack | same |
| Budget `arai-monthly`, 45 USD (20 until 18 Oct 2026), e-mail at 50 and 80 percent actual and 100 percent forecast | AWS Budgets | created directly with the Budgets API on 17 Oct 2026 |
| Configuration and secrets | Parameter Store `/arai/config/*` and `/arai/secret/*` | section 8.2 |
| On the VM: Compose stack (nginx with TLS, api, worker, db), DuckDNS timer, certificate renewal, nightly backup | `/opt/arai` | `deploy/aws/bringup.sh` |

One hostname (DuckDNS, free): `APP_HOST` is the UI and the API, public, no IP allowlist (D-044 as amended on 18 Oct
2026, AM-73). No Keycloak on the VM (AM-74): people sign in with the development login's personas (section 8.5).
What protects the instance: TLS, the personas' roles for every action and nginx request limits (sign-in 10 a minute
per address, API 20 a second). There is no shared login (removed on 21 Oct 2026, AM-75).

### 8.2 Parameter Store

`/arai/config/<NAME>` (String) and `/arai/secret/<NAME>` (SecureString). `bringup.sh` turns each into a shell variable.
A value that must be empty is written as `-`.

| Name | Kind | Meaning |
|---|---|---|
| APP_HOST | config | the DuckDNS name, e.g. `arai-demo.duckdns.org` |
| DUCKDNS_DOMAINS | config | the subdomain without `.duckdns.org`, e.g. `arai-demo` |
| LE_EMAIL | config | Let's Encrypt expiry notices |
| AUTH_DEV_USERS | config | optional: the personas and roles of the development login, `Asha=reviewer,approver;Admin=admin` (section 8.5); the six defaults when absent |
| AUTH_MODE | config | optional: `dev` (the personas, the default) or `password` (accounts with a password, AM-81; section 8.5) |
| AUTH_PASSWORD_USERS | config | with `AUTH_MODE=password`: the accounts created when they do not exist yet, in the format of AUTH_DEV_USERS |
| AUTH_INITIAL_PASSWORD | secret | with `AUTH_MODE=password`: the initial password of the listed admin accounts, replaced at their first sign-in; 12 characters or more, no single quote |
| POSTGRES_PASSWORD | secret | generated once at setup |
| DUCKDNS_TOKEN | secret | from duckdns.org after signing in |
| ANTHROPIC_API_KEY | secret | optional; without it every memo is unavailable by design |

```powershell
aws ssm put-parameter --name /arai/config/APP_HOST --type String --overwrite --value "arai-demo.duckdns.org"
aws ssm put-parameter --name /arai/secret/DUCKDNS_TOKEN --type SecureString --overwrite --value "<token>"
```

### 8.3 Create or update the stack, publish a release, bring the VM up

```powershell
# 1. the stack (once; the same command changes a parameter later)
$vpc = aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query "Vpcs[0].VpcId" --output text
$subnet = aws ec2 describe-subnets --filters Name=vpc-id,Values=$vpc Name=map-public-ip-on-launch,Values=true --query "Subnets[0].SubnetId" --output text
aws cloudformation deploy --stack-name arai-demo --template-file deploy\aws\stack.yaml --capabilities CAPABILITY_NAMED_IAM --parameter-overrides VpcId=$vpc SubnetId=$subnet
aws cloudformation describe-stacks --stack-name arai-demo --query "Stacks[0].Outputs" --output table

# 2. the release: an archive of the committed tree (the VM never needs GitHub credentials)
git archive --format=tar.gz -o $env:TEMP\arai.tar.gz HEAD
aws s3 cp $env:TEMP\arai.tar.gz s3://arai-819717422656-ap-south-1/release/arai.tar.gz

# 3. bring-up on the VM (idempotent: re-run after any release or parameter change)
$id = aws cloudformation describe-stacks --stack-name arai-demo --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text
aws ssm send-command --instance-ids $id --document-name AWS-RunShellScript --comment "arai bringup" --parameters file://deploy\aws\bringup-command.json --query Command.CommandId --output text
# follow it: aws ssm get-command-invocation --command-id <id> --instance-id $id ; or open a shell (Session Manager plugin):
aws ssm start-session --target $id
sudo tail -f /var/log/arai-bringup.log
```

The first bring-up waits until `APP_HOST` resolves to the instance (the DuckDNS timer runs first), obtains the
certificate and starts the stack.

### 8.4 Seed the experiment data

The VM needs `data/EXP-20261005-04/artifacts` (worlds, bundles, published experiment), never `private/`:

```powershell
aws s3 sync data\EXP-20261005-04\artifacts s3://arai-819717422656-ap-south-1/seed/artifacts --exclude "datasets/*"
# then on the VM (SSM shell):
sudo aws s3 sync s3://arai-819717422656-ap-south-1/seed/artifacts /data/artifacts
sudo chown -R 1000:1000 /data/artifacts
cd /opt/arai/app; sudo docker compose -f docker-compose.yml -f deploy/aws/compose.vm.yml restart api worker
```

Without the folder the instance runs in baseline fallback (section 2.2). Alternatively reproduce it on the VM with the
offline pipeline of `README.md` (about 40 minutes on a laptop, longer on a t3.small).

Then register and score W5401 and its monthly snapshots from the laptop, through the VM's API, as section 4.1 does
locally; `--base-url` names the public hostname (no shared login, AM-75):

```powershell
uv run --no-sync python scripts\history_demo.py --load --base-url https://arai-demo.duckdns.org
```

### 8.5 People

Since 27 Nov 2026 the VM signs people in with **accounts and passwords** (AM-81, section 2.8): `/arai/config/AUTH_MODE`
is `password`, `/arai/config/AUTH_PASSWORD_USERS` names the six people below, and `/arai/secret/AUTH_INITIAL_PASSWORD`
is the password **Admin** starts with (it opens no other account). Read it with
`aws ssm get-parameter --name /arai/secret/AUTH_INITIAL_PASSWORD --with-decryption --query Parameter.Value --output text`,
sign in as Admin and choose your own password; the initial one is then spent. The other five accounts cannot sign in
until Admin gives each a password in People & access (**New password**), which the person replaces at the first
sign-in. Admin also adds people and sets roles there; everyone can change their own password from Profile. An account
that exists is never changed by a bring-up, so editing the parameters afterwards only adds new names. To load the
demonstration through the API, the script signs in as Admin, Asha, Meera and Ravi with their own passwords, read from
the environment (`$env:ARAI_PASSWORD_ADMIN`, `$env:ARAI_PASSWORD_ASHA`, `$env:ARAI_PASSWORD_MEERA`, `$env:ARAI_PASSWORD_RAVI`), then
`uv run --no-sync python scripts\history_demo.py --load --base-url https://arai-demo.duckdns.org`.
To go back to the personas, set `/arai/config/AUTH_MODE` to `dev` and re-run bring-up; the accounts stay in the
database, unused.

**Admin's password on the VM.** Nobody can read a password back: only a hash is stored. What can be read is the
initial password, and it works only until Admin's first sign-in. All commands need a profile for account 819717422656
(`aws login --profile arai --region ap-south-1`, then `$env:AWS_PROFILE = "arai"; $env:AWS_DEFAULT_REGION = "ap-south-1"`).

*Admin has never signed in:* the initial password is Admin's password.

```powershell
aws ssm get-parameter --name /arai/secret/AUTH_INITIAL_PASSWORD --with-decryption --query Parameter.Value --output text
```

Sign in at https://arai-demo.duckdns.org as `Admin` with it and choose your own (12 characters or more). Keep the new
one in a password manager; from then on the initial password opens nothing.

*Admin has signed in before and the password is lost* (and no other admin can give a new one in People & access): add a
second admin account for the time of the repair. A bring-up creates the names that do not exist yet and leaves every
existing account, password and role as it is.

```powershell
# 1. read the list of accounts, and add a new name with the admin role at its end
aws ssm get-parameter --name /arai/config/AUTH_PASSWORD_USERS --query Parameter.Value --output text
aws ssm put-parameter --name /arai/config/AUTH_PASSWORD_USERS --type String --overwrite --value "<the list as read>;Recovery=admin"

# 2. bring-up (as 8.3, step 3; about four minutes, the site answers 502 for some seconds)
$id = aws cloudformation describe-stacks --stack-name arai-demo --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text
aws ssm send-command --instance-ids $id --document-name AWS-RunShellScript --comment "arai bringup" --parameters file://deploy\aws\bringup-command.json --query Command.CommandId --output text
aws ssm get-command-invocation --command-id <id> --instance-id $id --query Status     # Success

# 3. the password Recovery starts with
aws ssm get-parameter --name /arai/secret/AUTH_INITIAL_PASSWORD --with-decryption --query Parameter.Value --output text
```

4. Sign in as `Recovery` with that password and choose another when asked.
5. People & access, **New password** on Admin's row: type a first password for Admin. Admin's sessions end and a lock
   on the name is lifted.
6. Sign out, sign in as `Admin` with that first password and choose your own.
7. As Admin, People & access, **Disable** on Recovery's row (an admin cannot disable their own account, so this is done
   from Admin's).
8. Put the list of step 1 back without `Recovery=admin` (`aws ssm put-parameter ... --overwrite`). No bring-up is
   needed: the parameter is read only when accounts are created, and a disabled account stays disabled.

Any other person's lost password needs none of this: Admin gives a new one in People & access (section 2.8).

Before that, and still when `AUTH_MODE` is `dev` or absent, the VM runs the development login (AM-74): the sign-in page lists personas and anyone picks one; there are no
passwords at all (the shared login was removed on 21 Oct 2026, AM-75). The defaults are the six of section 2.5 (Asha, Ravi and Meera review and
close escalated cases, Arjun reviews, Priya views, Admin administers). Other names or roles: set `AUTH_DEV_USERS` and re-run
bring-up. Anyone who reaches the URL can act as any persona, including Admin; the data on the VM is synthetic (section 8.4).

```powershell
aws ssm put-parameter --name /arai/config/AUTH_DEV_USERS --type String --overwrite --value "Asha=reviewer,approver;Kabir=reviewer;Priya=viewer;Admin=admin"
```

### 8.6 Start, stop, backups, restore

The VM stays on continuously for the first three months (to about 18 January 2027; about 25 USD a month against the
Free plan credits, design document section 6). For a heavy scoring session, resize: stop, `aws ec2 modify-instance-attribute
--instance-id $id --instance-type c7i-flex.large`, start; and back to `t3.small` afterwards. After the three months,
between sessions:

```powershell
aws ec2 stop-instances --instance-ids $id      # between sessions; the volumes and the parameters are all that costs
aws ec2 start-instances --instance-ids $id     # DuckDNS gets the new address within 30 s; the containers restart themselves
```

Backups: `/etc/cron.d/arai-backup` runs `deploy/aws/backup.sh` at 02:30 UTC: a dump of `arai` to
`s3://.../backup/db/` and a sync of `/data/artifacts` to `s3://.../backup/artifacts/`. Restore a database on a fresh
VM after bring-up: `zcat arai-<stamp>.sql.gz | docker compose ... exec -T db psql -U arai arai`.

Clear the demo state (notes, runs, datasets with their files; models, people and sessions stay) with
`scripts/db_clear.py`, fed to the api container on stdin because the image carries only `src/`; `--dry-run` first:

```bash
cd /opt/arai/app
sudo docker compose -f docker-compose.yml -f deploy/aws/compose.vm.yml exec -T api uv run --no-sync python - --all --yes < scripts/db_clear.py
```

### 8.7 Public access

The UI is reachable by anyone at `APP_HOST`; there is no Vercel address, no IP allowlist (both dropped on 18 Oct
2026, AM-73) and no shared login (dropped on 21 Oct 2026, AM-75). Visitors open the URL and pick a persona
(section 8.5). Keycloak single sign-on remains available for a later real deployment (section 2.6 and
`.env.example`); it is not on this VM.

### 8.8 OPS-AC-05

From any machine, `.\scripts\ops_ac_05.ps1` with the hostname writes `reports\ops-ac-05\<date>\result.json`. It
checks the HTTPS redirect, the health route open without credentials, a protected route refused without a session,
the development login's personas, the closed database port and the sign-in rate limit. Two checks are manual and listed in the result: a
sign-in as the viewer persona followed by a role refusal, and the idle session expiry. The same sign-in path is
checked end to end on a laptop by `tests\e2e\vm_devlogin_check.py` (section 5, step 5). Record the outcome and
the evidence path in `final-spec/acceptance-register.csv`.

### 8.9 Rebuild or tear down

Deleting the stack keeps the bucket (Retain) and snapshots the data volume (Snapshot); a new `aws cloudformation deploy`
with the same parameters and a bring-up restores the dump and syncs the artifacts back. Tear down for good:
`aws cloudformation delete-stack --stack-name arai-demo`, then empty and delete the bucket by hand and delete the
`/arai` parameters.

### 8.10 Update the VM to a new release (last done on 17 Dec 2026)

The VM was brought up in October with the earlier screens and the two-person approval workflow (commit `3abbc7e`,
tag `deployed-aws-2026-10-21`). On 26 Nov 2026 it was updated to `main` at `d88667e`: the screens of the Penpot
design, the workflow Open, In Review, Escalated, Closed, the analyst view and API contract 3.3.0 (decisions AM-76 to
AM-80). On 17 Dec 2026 it was updated three times with the same steps and no reload of the demonstration data:
to `c52992c` (shorter on-screen copy), to `92a571d` (the revamped screens of section 4.2) and to `3306f0e` (their
cleanup); the API contract served is 3.4.0. Each time the release that was running was kept beside the new one as
`release/arai-<commit>.tar.gz` (`arai-8d984b9`, `arai-c52992c`, `arai-92a571d`); to go back, copy one of them over
`release/arai.tar.gz` and run the bring-up again. After these updates the health endpoint, the site and the text of
the served bundle were checked; nobody signed in to check the pages, and the browser walkthrough was not run. An update is a backup, a new release and a bring-up, then, when the stored results of earlier runs lack what
the new screens show, a reload of the demonstration data. These are the steps as they were run, from the repository
root on `main`, with a profile for account 819717422656 (`aws login --profile arai --region ap-south-1`, then
`$env:AWS_PROFILE = "arai"; $env:AWS_DEFAULT_REGION = "ap-south-1"`).

**Release only from `main`.** The VM runs `main` and nothing else. A change on a branch is merged into `main` first
(a pull request on GitHub), and the release is `main`'s HEAD as GitHub has it; a feature branch is never archived or
deployed to the VM, not even to try it out (try it locally, section 2). If step 0 below does not show `main` level with
`origin/main` and a clean tree, stop.

```powershell
# 0. what will be released: the committed tree of main, level with GitHub
git checkout main; git pull; git status --short        # nothing to commit, apart from untracked files
git status -sb | Select-Object -First 1                # ## main...origin/main, with no [ahead] or [behind]
$bucket = "s3://arai-819717422656-ap-south-1"
$id = aws cloudformation describe-stacks --stack-name arai-demo --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text

# 1. before anything changes: keep the release that is running under its commit id, and take a database backup now
aws s3 cp $bucket/release/arai.tar.gz $env:TEMP\arai-running.tar.gz
git get-tar-commit-id < $env:TEMP\arai-running.tar.gz     # in Git Bash: gzip -dc arai-running.tar.gz | git get-tar-commit-id
aws s3 cp $bucket/release/arai.tar.gz $bucket/release/arai-<commit>.tar.gz
aws ssm send-command --instance-ids $id --document-name AWS-RunShellScript --comment "arai backup before update" --parameters 'commands=["BUCKET=arai-819717422656-ap-south-1 APP_DIR=/opt/arai/app /opt/arai/backup.sh"]'

# 2. the release (as 8.3, step 2)
git archive --format=tar.gz -o $env:TEMP\arai.tar.gz HEAD
aws s3 cp $env:TEMP\arai.tar.gz $bucket/release/arai.tar.gz

# 3. bring-up (as 8.3, step 3): rebuilds the images with the new UI and restarts api, worker and web (about four
#    minutes on the t3.small; the site answers 502 for some seconds). The API applies the new schema versions when it
#    starts; 14 and 15 only add (two more review kinds, one column), so nothing is lost.
aws ssm send-command --instance-ids $id --document-name AWS-RunShellScript --comment "arai bringup" --parameters file://deploy\aws\bringup-command.json --query Command.CommandId --output text
aws ssm get-command-invocation --command-id <id> --instance-id $id --query Status     # Success; the log is /var/log/arai-bringup.log

# 4. check before touching any data
curl.exe -s https://arai-demo.duckdns.org/api/v1/health                      # alive, scoring_ready, promoted_model_ready true
curl.exe -s https://arai-demo.duckdns.org/api/v1/openapi.json | Select-String '"version": ?"3.4.0"'
```

Open https://arai-demo.duckdns.org and sign in: on the release of that date the dark top bar and the sidebar with
Dashboard, Risk Queue, Investigations and the rest showed. On a release with the screens of 17 Dec 2026 (section 4.2)
look for the sidebar with Dashboard, Cases, Products / SKU, Analytics, Datasets and Audit log, and the header with
Data as of and Cases in queue. Runs scored by an earlier release stay readable, with two limits: their Dashboard says the
trends are missing (they were scored before the daily figures were stored), and their reviews are those of the
earlier workflow, shown as Escalated or Closed.

To give the VM the full demonstration (trends, the product aggregates, and the August outcomes written under the new
workflow), clear the demonstration world and load it again. This removes the notes, runs and datasets of W5401 on the
VM; other worlds, models, people and sessions stay (section 8.6). Look first with `--dry-run`.

```bash
# on the VM (SSM shell, or the same lines through aws ssm send-command)
cd /opt/arai/app
sudo docker compose -f docker-compose.yml -f deploy/aws/compose.vm.yml exec -T api uv run --no-sync python - --all --world W5401 --dry-run < scripts/db_clear.py
sudo docker compose -f docker-compose.yml -f deploy/aws/compose.vm.yml exec -T api uv run --no-sync python - --all --world W5401 --yes < scripts/db_clear.py
```

```powershell
# from the laptop: the twelve snapshots of W5401 must exist locally (section 4.1, step 1); then register and score them
# through the VM's API and write the three August outcomes. On a t3.small allow a minute or more per snapshot.
uv run --no-sync python scripts\history_demo.py --load --base-url https://arai-demo.duckdns.org
```

Afterwards the header should read Cases in queue 284 (with Model detail ticked: Source W5401, Customers scored
5,676), the Dashboard's Risk level panel 86 Critical and 198 High, and under More at the foot of the Dashboard the
panel "Since the previous dataset (09 Aug 2026)" should show.

Going back: the previous release is not kept on the VM, which is why step 1 keeps it in the bucket. Copy
`release/arai-<commit>.tar.gz` over `release/arai.tar.gz` and repeat step 3 (the October release is
`release/arai-3abbc7e.tar.gz`). An earlier release does not undo schema versions; if it cannot run on the newer
schema, restore the database backup of step 1 as section 8.6 describes.
