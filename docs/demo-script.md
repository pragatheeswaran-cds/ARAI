# Demo script: the ARAI workbench on world W5401

> **Revised 17 Dec 2026** for the revamped screens (`main` at `3306f0e`): one **Cases** page with four views (Review
> queue, My cases, All customers, Linked groups) in place of Risk Queue, Investigations, Customers and Network Graph;
> the case page with its customer strip, five tabs and the decision side panel; the shorter Dashboard; **Datasets** in
> place of Configuration. The workflow is the one of 22 Nov 2026 (decisions AM-76 to AM-78), with the first status now
> written **Not started** instead of Open. The story, the timings and every model and evaluation number are unchanged:
> they are those of W5401 as scored in October and re-scored in November. The slide deck in `docs/demo-deck/` was
> revised with this script (the names and click paths on its slides and in its notes; see its README).
>
> **Screenshots.** No screenshot of the revamped screens exists yet. The files named in each scene are in
> `reports/ui/2026-11-22/` (the Penpot layout of November) and `reports/ui/2026-10-16/` (the layout before it); both
> show earlier layouts and are kept as a guide to the content only. The browser walkthrough
> (`tests/e2e/walkthrough.py`) was updated to the new navigation on 17 Dec 2026 but has not been run since, so it has
> not yet produced new screenshots.
>
> **Figures.** Where a scene quotes a number that is a property of the data or the model (284, 5,676, rank 553, 12 of
> 29 units), it is the number of the earlier revisions of this script. Figures that depend on what has been reviewed on
> the instance (how many cases are not started, the review outcomes, the amounts in the refund rows) are not quoted:
> read them off the screen during the rehearsal.

A story and a click-by-click flow for a 20 to 25 minute demonstration of the return-abuse workbench. The slide deck
built from it is in `docs/demo-deck/`. Every number
below is what the screens show for the demonstration world W5401 scored on experiment 4, on its latest run
(`run-020e5490d88f48c28e8c`, re-scored 16 Oct 2026 under API contract 1.14.0 with the revised ring rule). The first
run of 15 Oct (`run-ed95a0e2fd3e49a69d4d`) has the same scores, ranks and selection. Since API contract 1.15.0 the
same world also holds its monthly snapshots from 9 October 2025 to 9 August 2026, the same customers month by month for a year, so a
customer's history shows on the queue, the case and the Dashboard (RUNBOOK.md section 4.1).

The data is simulated. Say so at the start and at the end: the application reads a synthetic world of 10,000
customers of an online apparel retailer (brands A to D, prices in INR, one year of history). The numbers show
that the method works on worlds the generator can produce; they are not results on real returns.

---

## 1. The story in one paragraph

A returns team can look at about five percent of its active customers each period. Today it picks them by return
rate, which fills the list with honest heavy returners and misses most of the people who game the returns
process: those who claim parcels never arrived, who return occasion wear after the event, and small groups of
linked accounts that claim on the same products within days of each other. ARAI ranks the same customers with a
model trained on the pattern of what they return and when, keeps the return-rate rule beside it for comparison,
and hands every case to a reviewer with the evidence, denominators and caveats on the page. Nothing on the screen
is a finding of misconduct: it is a queue of places worth a look, with the record laid out so that whoever takes the
case next, the lead who closes it or the customer-service agent who answers the call, can check the reviewer's reading.

Three characters carry the demo:

| Character | Who they stand for | Where they appear |
|---|---|---|
| Priya, returns operations lead | Owns the review budget and wants to know what the queue costs in honest customers | Dashboard, Analytics |
| Arjun, first-line reviewer | Works the queue, writes notes, starts reviews, clears cases or escalates them | Cases (Review queue, My cases), the case page (Investigation details) |
| Meera, lead | Closes escalated cases with the outcome the investigation team reports | The decision panel, the escalated band, the bell |

Each character is a person of the development login with the matching role (since API contract 1.16.0): Priya is a
viewer, Arjun a reviewer, Meera a reviewer and approver (the lead); Asha, Meera and Ravi wrote the August
history, and Admin registers and scores. Sign in as the character whose part you are playing; every note and decision
is recorded under the person signed in. `AUTH_DEV_USERS` changes the list (RUNBOOK section 2.5).

---

## 1b. Telling it as two weeks: the rule's week and the product's week

The story below says why the product is better without naming a capability. It is one reviewer's week, told twice:
same retailer, same 10,000 customers, same 284 review slots. Only the way the list was built differs. Use it as the
spine of the demo, with the scenes in section 4 as the evidence for each line; the baseline is shown inside the
product at every step (section 1c), so no separate baseline demonstration is needed.

**The week with the return-rate list**

- *Monday morning, 284 names.* Every one of them returns a lot. That is all the list knows. Arjun opens the first
  case, sees a 45 percent return rate, and has nothing else to look at.
- *Four of five visits find nothing.* On the validation worlds the rule is right 22.7 percent of the time. Arjun
  spends most of his week clearing people who buy three sizes and keep one.
- *The rule punishes loyalty.* 44 percent of honest heavy returners get a review. These are the best customers of a
  fit-sensitive category, and they are the ones being contacted.
- *The real cases never arrive.* Half of the customers who falsely claim a parcel never arrived stay below the
  heavy-returner line, and the rule finds fewer than one in three of them. A ring spreads its claims across several
  accounts, and the rule finds one ring member in four. The number the list uses cannot see what they do.
- *Friday, a decision nobody can defend.* Arjun escalates three people. If one of them calls to complain, the only
  answer is "your return rate is high". Nobody downstream can check it, because there was nothing to check.

**The same Monday, the other list**

- *284 names again, three quarters of them different.* 209 customers the rule would have reviewed are gone. 209 the
  rule never showed are here. 75 are on both.
- *Three of four visits find something.* Precision 74.3 percent on the validation worlds, 76.6 percent on the final
  test, and on this demo world 232 of the 284 against the rule's 75. Same budget, same hours, three times the yield.
- *The loyal customer is left alone.* Under 5 percent of honest heavy returners are reviewed instead of 44. The
  cleared list is on screen so the team can argue with it.
- *The first case explains itself.* Rank 1 bought 29 units and sent back 12 where a buyer of the same products would
  send back about 6. Four returns in thirteen went back late in the window. The rule ranked this customer 553rd.
- *Rings appear as rings.* Rank 4 is one of five linked accounts, four of them on the list, with a claim on the same
  product within days of each other. The reviewer sees the group once, not five strangers.
- *Friday, a decision with a record.* Arjun opens the case, writes what he saw and escalates it. Meera closes it
  with the outcome, confirmed or not, and both names and times are kept. If the customer calls, there is an answer.

**The three lines to repeat**

1. *Same budget, three times the hits.* The money is not in more reviews. It is in better ones.
2. *Return rate measures loyalty as often as abuse.* Ranking on it sends your best customers to the fraud desk.
3. *A queue you can argue with.* Every case shows its expectation, its denominators and the record behind each link,
   and every decision carries a name, a time and a note.

Say the week-one lines while the Dashboard and the queue are on screen, before any filter is touched; say the
week-two lines as each scene produces its evidence; say the three lines at the close.

## 1c. Where the baseline shows inside the flow

The rule is visible at every step of the product, which is itself part of the message: the product does not hide
what it replaced.

| Screen | What shows the rule | Line it supports |
|---|---|---|
| Dashboard with **Model detail** on, the closed **More** section, "Model and return-rate rule compared" | 209 selected by the model and not by the rule, 209 by the rule and not by the model (so 75 of the 284 are on both) | Three quarters of the two lists differ |
| Cases, Review queue with **Model detail** on, column "Return-rate rule" | The rule's rank for every customer: rank 1 is the rule's 553rd, rank 5 its 2,254th | The real cases never arrive |
| Cases, Review queue with **Model detail** on, More filters, "Model and return-rate rule: Selected by the rule, not by the model" | The 209 the rule would have reviewed | The rule punishes loyalty |
| Cases, Review queue, Show "Cleared heavy returners" | The customers above the 40.6 percent cutoff the model left out, each marked "cleared heavy returner"; the "i" beside the customer gives the reason it was left out and what was not observed (no claims, no late returns, no links) | The loyal customer is left alone |
| Case page with **Model detail** on, Evidence tab, "Analyst rules that would have fired" | The five legacy rules against this case | A decision nobody can defend, then one with a record |
| Analytics, "Customers labelled as return abuse reached, against alerts used" | First 58 alerts: 58 abusers against 19; 0 honest heavy returners against 39 | Same budget, three times the hits |
| Analytics, "How often each ranking is right" | Rule 22.7 percent, analyst rulebook 32.4, model 74.3 | Four of five visits find nothing |

## 1d. Optional cold open: the week with the rule, live

The product can serve the return-rate rule on its own: that is what it does when no model has passed the gate. A
second instance in that state, on the same W5401 data, lets the audience see week one instead of hearing it.

```powershell
uv run arai baseline-rehearsal          # http://127.0.0.1:8011, keeps its own database; first start scores W5401 (about 15 s)
```

Run it beside `uv run arai local` (port 8000); the two never share a folder. Open http://127.0.0.1:8011 in a
second tab. What the room sees: the banner saying no candidate passed the gate and the return-rate ranking is
active; 284 names ranked by a return-rate percentile with nothing else in the score column; no comparison views
and no rule column, because there is nothing to compare against; and the first case, a high return rate with no
pattern that explains the rank. Say the week-one lines over it, ninety seconds at most, then switch to the port
8000 tab: "same Monday, the other list". If the second instance is not running, skip this and tell week one from
the premise slide; nothing else in the demo depends on it.

The instance's fixture is in git under `rehearsal/baseline` (see its README); its database sits beside it and is
not tracked, so its notes and runs persist between starts on one machine like the main instance's. `--fresh`
rebuilds the fixture from the current bundles and empties that database; `--port` and `--demo-world` change the
defaults.

---

## 2. Before the audience arrives

0. For the cold open (section 1d), start `uv run arai baseline-rehearsal` first and check http://127.0.0.1:8011
   shows the baseline banner and a scored run.
1. Start the application and wait for the health line (RUNBOOK.md section 2; every environment command is in its section 0):
   ```powershell
   uv run arai local
   curl.exe -s http://127.0.0.1:8000/api/v1/health
   ```
   `scoring_ready` and `promoted_model_ready` must both be `true` and `model_kind` must be `supervised`.
2. Open http://127.0.0.1:8000. With **Data as of 09 Sep 2026** in the header, the strip beside it must read **Cases
   in queue 284** (of 284 budget) and the Dashboard tile **In the review queue** 284, 5.0% of ranked customers; with
   **Model detail** ticked the strip adds **Source W5401** and **Customers scored 5,676**. If the Dashboard says no
   scored run is available, register and score W5401 (RUNBOOK.md section 4), about 15 seconds.
2b. Load the monthly snapshots of W5401 and the three August review outcomes (RUNBOOK.md section 4.1:
   `uv run arai snapshot W5401 --as-of 2025-10-09 2025-11-09 2025-12-09 2026-01-09 2026-02-09 2026-03-09 2026-04-09 2026-05-09 2026-06-09 2026-07-09 2026-08-09` once, then with the instance up
   `uv run --no-sync python scripts\history_demo.py --load`). Open **More** at the foot of the Dashboard: the panel
   **Since the previous dataset (09 Aug 2026)** must read 249 also in the previous queue, 35 new to the queue, 2
   closed on an earlier dataset and 22 that left the queue.
3. Sign in as **Arjun** on the sign-in page. Signing out and in as another character takes two clicks (**Sign out**
   at the foot of the sidebar, under "Signed in as").
4. Know the state the walkthrough leaves behind: the top-ranked case W5401-C03245 is already **In Review**, opened
   by "Walkthrough reviewer" before sign-in existed, with a few walkthrough notes on it (newer ones by Ravi), and each
   walkthrough run since opens one more case as Ravi. That is useful (section 4.4 uses it); do not
   wipe it unless you want to start the review live.
5. Investigation memos read **Memo unavailable. This deployment has no key for the drafting model.** unless
   `ANTHROPIC_API_KEY` is set in the environment the server runs in. Decide beforehand which version you are showing
   (section 4.3).
6. Close other tabs on port 8000 so the "Load more" paging and filters behave as rehearsed. Window width of
   1440 px matches the screenshots.

## 2a. Demonstrating from the public VM instead of a laptop

Since 19 October 2026 the same workbench runs at **https://arai-demo.duckdns.org** (docs/design/aws-deployment.md
section 6, RUNBOOK section 8). It holds W5401 scored on its latest snapshot and the eleven earlier monthly snapshots
back to 9 October 2025, so every scene of this script works there unchanged, with these differences:

- **Accounts and passwords.** Since 27 November 2026 the VM signs people in with a user name and a password (AM-81,
  RUNBOOK 8.5); the sign-in page shows no list of people. Sign in as the character you are playing with that
  account's password, which Admin sets in People & access. Other people with accounts write notes there too, so
  expect notes you did not write and say that the data is synthetic.
- **One instance for everyone.** Notes and decisions written during a demonstration stay. To start from the
  rehearsed state, remove a world's runs and notes with `scripts/db_clear.py` (RUNBOOK 8.6) and score it again, or
  demonstrate on a sample world (`samples/`) and clear only that world afterwards (`--world W7001N300`).
- **Slower scoring.** The VM is a t3.small: scoring 10,000 customers takes a minute or more, not 13 seconds. For a
  live upload use `samples\01-ordinary-300` (300 customers, a few seconds) rather than W5401 again.
- **No memos.** `ANTHROPIC_API_KEY` is not set on the VM, so every memo reads **Memo unavailable. This deployment has
  no key for the drafting model.** (section 4.3's "without a key" version).
- **No cold open.** The baseline rehearsal instance of section 1d is not on the VM; tell week one from the premise
  slide.
- **Rate limits.** nginx allows ten sign-in requests a minute per address; switching characters a dozen times in a
  minute answers 429 for the rest of that minute.

The checks of section 2 become: open the address, `curl.exe -s https://arai-demo.duckdns.org/api/v1/health` shows
`scoring_ready` and `promoted_model_ready` true with `model_kind` supervised, and after signing in as Priya the header
reads **Cases in queue 284**, the Dashboard tile **In the review queue** reads 284, and **More** at the foot of the
Dashboard holds the **Since the previous dataset (09 Aug 2026)** panel.

---

## 3. Running order

| Minute | Scene | Screen | Point made |
|---|---|---|---|
| before 0 | Cold open, optional | Baseline rehearsal instance, port 8011 | The week with the rule, seen live: a queue with nothing but a return-rate percentile |
| 0 to 2 | Why return rate is the wrong queue | Dashboard | What is returned and refunded, the 284 in the queue and where their review stands; 209 customers the model selects that the rule does not, and the reverse |
| 2 to 6 | The queue a reviewer sees | Cases, Review queue | Four levels anchored to the budget, Critical for members of a coordinated group, groups shown together, the rule's rank beside the model's |
| 6 to 13 | One case end to end | Case page (Investigation details), W5401-C03245 | What drives the score, expected against actual, return lines to check, notes; clear, or escalate and close |
| 13 to 17 | A ring, and the same ring last month | Case page, W5401-C08645: Linked accounts tab, then History tab | Five linked accounts, one matched claim; closed as confirmed on the August snapshot, back at rank 4 as September's own case |
| 17 to 19 | Products, not people | Products / SKU | Two styles with similar return rates and different stories; whose problem each is |
| 19 to 23 | What the numbers rest on | Analytics | Curves, precision against the rule, honest customers reviewed, final test, limits |
| 23 to 25 | How a new month gets in | Datasets, then the Dashboard | Eight files, validation, the three steps Upload, Score, View results; the same customers next month: 249 again, 35 new, 22 left |

If time is short, drop the ring scene and the upload scene; the story holds without them.

---

## 4. Scene by scene

### 4.1 Dashboard (0 to 2 minutes)

Screenshot `01-overview.png` (earlier layout).

Open on the **Dashboard**. The sidebar names the product (ARAI, Return review), lists the pages (Dashboard, Cases,
Products / SKU, Analytics, Datasets, Audit log and, for an admin, People & access) and says at its foot who is signed
in. The header above the page says which dataset is shown (**Data as of 09 Sep 2026**, a switcher over every scored
snapshot), how many **Cases in queue** there are (284 of 284 budget) and when the data was scored; the **Model
detail** switch and the bell are at its right.

The top of the page is five tiles over the whole dataset: **Return rate** (units requested back over units purchased,
ranked customers), **Refunded** (all customers, with the change against the previous dataset), **In the review
queue** (284, 5.0% of ranked customers), **Not started** (the cases no reviewer has opened yet) and **Refunded to
customers in the queue** (about INR 52.1 lakh; the tile writes the amount in full rupees). Say: "Selected for review,
not confirmed. This is everything those 284 people were refunded, not the amount in question and not a loss." The "i"
on the last tile says the same and gives the part paid on transaction claims.

Under the tiles, two panels:

- **Refunds paid, by where the customer's review stands.** Four rows, each a part of the row above it: **All
  customers**, **In the review queue**, **Decided by a reviewer** and **Closed as confirmed**, every row with its
  customers, the refunds paid to them and their share of all refunds. Read the line over the bars: "All refunds paid
  to these customers, not the amount in question."
- **Review outcomes so far.** **Confirmed**, **Cleared or not confirmed** and **Undecided**, with how many escalated
  cases still await an outcome. With fewer than 30 decided cases the panel gives the counts in words and no
  percentage ("too few for a rate (needs 30)"). Say: "The product will not print a rate off a handful of cases."

Then three panels of bars, each row a link to the cases it counts: **Risk level** (86 Critical, 198 High, 307 Medium,
5,085 Low), **Case progress** (Not started, In review, Escalated, Closed) and **Patterns in the queue** (what was
observed among the 284; a customer can show several; the first four are shown and the rest open in place).

Say: "Ten thousand customers, of whom 5,676 have enough mature purchase history to be ranked at all. The team's
budget is five percent of those: 284 customers. The question is which 284."

The comparison with the rule is model detail and sits out of the analyst's way. Tick **Model detail** at the right of
the header (section 4.2 says why it is a switch) and open **More: trend, channels and changes since the previous
dataset** at the foot of the page. The section holds **Returns over time** (refunds paid to the customers in the
queue by day, with a **Period** selector and the period before it as a dashed line), **Returns by channel**, **Since
the previous dataset (09 Aug 2026)** (section 4.7 uses it) and, with Model detail on, two more panels.

Point at **Model and return-rate rule compared**:

- Selected by the model, not by the return-rate rule: **209**.
- Selected by the return-rate rule, not by the model: **209**.
- That leaves **75** of the 284 on both lists. The panel does not print the 75; say it.

Say: "Three quarters of the two lists differ. The rest of the demo is about why the model's 209 are the better
use of a reviewer's hour, and how a reviewer can check that for themselves on every case."

Then point at the two bars at the top of the same panel, **Refunds paid over the whole dataset**, one for each queue
(the screen writes the amounts in full rupees):

| Queue | Refunds paid | Of which on transaction claims |
|---|---|---|
| Selected by the model (284 customers) | INR 52.1 lakh | INR 20.5 lakh |
| Would be selected by the return-rate rule (284 customers) | INR 57.7 lakh | INR 9.5 lakh |

Say: "The rule reviews more money. The model reviews more than twice the money paid out on claims where nothing
came back to inspect." The "i" on the panel says what the callout used to: these are observed refunds, not losses.

Because this world is simulated and its labels were published, the panel above it, **Measured against benchmark
labels**, shows what no real deployment can: **341 of 5,676** ranked customers labelled as return abuse (6.0
percent), **232 of the first 284** in the queue, 18.3 percent of the queue not labelled, and **75 of 284** for the
return-rate rule at the same budget. The panel's "i" says live data carries no labels.

Do not read the **Start here** list aloud yet (the highest-ranked cases nobody has opened); click **Open the review
queue** under it, or **Cases** in the sidebar, to move on.

### 4.2 Cases: the review queue (2 to 6 minutes)

Screenshots `02-queue.png`, `03-queue-rule-only.png`, `04-queue-grouped.png`, `03-queue-cleared.png` (earlier layout).

**Cases** is one page with four views as tabs, each with its count: **Review queue** (284), **My cases**, **All
customers** (10,000) and **Linked groups**. It opens on the review queue. Four tiles count the queue by where the
review stands: **Not started**, **In Review**, **Escalated** and **Closed**, each with its share of the 284; pressing
one lists those cases. Under the filters, the **Level** chips count every ranked customer: Critical 86, High 198,
Medium 307, Low 5,085. The list opens on the review set: 50 rows and a **Load more** button, 284 in total.

The screens open in the analyst view: one row per case, and nothing of the model's internals. **Model detail**, ticked
on the Dashboard, adds the Return-rate rule column here, the source, the customers scored and the queue threshold to
the header, and on the case the points behind each line of the score, the analyst rules and the threshold slider. Say
why it is a switch: an analyst reads the first view all day, and the second is there when someone asks how the model
got there. The choice stays in the browser.

Walk the columns left to right:

- **Rank and Case.** A case is the review of a customer in this snapshot, so its identifier is the snapshot's date
  and the customer's own number (CASE-260909-03245 for W5401-C03245 on the 09 Sep 2026 snapshot); the same customer's
  August case is CASE-260809-03245. A customer outside the queue that nobody acted on has no case and is listed by
  its customer ID. Under the case, in grey, what changed since the previous dataset: "new", or the rank it had there ("was #3").
- **Score.** A bar and a number: a percentile against the training worlds, not a probability. The threshold for
  this run is 95.5 (the header's **Queue threshold** with Model detail on); the queue is everyone at or above it.
- **Level.** Anchored to the budget, not to fixed bands: a customer selected for review is **Critical** as a
  member of a detected coordinated group (a ring, in the data model's word) and **High** otherwise; Medium scores 90
  or above and is not selected; Low is the rest. The "i" beside the heading has the one-sentence rule.
- **Patterns.** Short chips such as "Late returns" or "Shared identifiers"; a row shows two and counts the rest.
  Point at a row's chips for the numbers: two or more late returns, 4 of 13 item-return lines. Each carries its
  denominator.
- **Status.** Not started, In Review, Escalated, Closed, and under it who holds the case and for how long. Point at
  it for who opened or decided the case and the latest note; a case decided on an earlier snapshot carries a line
  such as "earlier: confirmed".
- **Next step.** A presentation rule over the results, not a model output: **Escalate** (98 customers) is
  selected and in a coordinated group or with the wardrobing indicator elevated; **Hold** (186) is selected
  otherwise. It is shown until somebody starts the review.
- **Return rate, Refunded (INR), Linked.** Units returned over units bought as a bar, with a line and a second
  figure for the rate expected for the customer's basket; refunds paid in rupees (an asterisk marks a part paid on
  transaction claims; point at it for the amount); and the size and kind of the customer's linked-account group,
  which is a link to the group.
- **Return-rate rule** (Model detail). The rule's own rank and whether the rule would have selected the customer.

Now three filter moves, each of which changes the address bar so a view can be sent as a link:

1. Open **More filters** and set **Model and return-rate rule: Selected by the rule, not by the model** (the filter
   is there with Model detail on; it switches **Show** to All customers by itself). The rows are the rule's 209:
   high return rates, no claim or timing pattern, and the model leaves them out of the queue. Say: "These are mostly
   the honest heavy returners the rule has always sent for review."
2. **Clear filters**, then under **More filters** set **Group rows: By linked-account group**. Members of the same
   group sit under their first member, so a reviewer sees the group once. 86 of the 284 are members of a coordinated
   group, across 30 such groups; 19 more are household members, which the kind rule labels differently and the queue
   does not escalate for.
3. **Show: Cleared heavy returners.** Customers above the heavy-returner cutoff (a return rate of 40.6 percent in
   this run; the line above the table writes it as 41%) whom the model did not select. Each row reads "cleared heavy
   returner" under the customer, and the "i" beside it gives the reason it was left out, mostly "below the review
   threshold", followed by what the model did not see for that customer, for example "no claims matched by a linked
   account, no late returns, no linked accounts". Read one aloud: the argument is in what is absent. Say: "This is
   the list the rule would have reviewed and the model argues you need not. It is on the page so that the argument
   can be lost as well as won." If asked how often the model is wrong here: in the functional review of this run, 21
   of the 443 cleared heavy returners were abusers.

With any of these views on screen, point at **Export this view as CSV**: every row of the current filters, with
refunds, status and who opened or decided each case, for the returns-policy or service team. No note text leaves
the system that way.

**Clear filters**, type the last five characters of the top customer's id (`03245`) into **Search by customer ID,
email or phone**, press Enter, and open the case with the keyboard (Tab to the case link, Enter) to show the queue
works without a mouse.

If there is time, show the bulk action: tick three cases that are Not started, write one note in the bar that
appears and press **Start review**. The page says how many were started and, for any that were refused, why.
(**Clear cases** and **Escalate cases** in the same bar ask once more before anything is sent.) The **My cases**
tab then lists the cases the signed-in person has in review or escalated, and **Cases** in the sidebar carries the
count ("3 mine").

### 4.3 One case end to end: W5401-C03245 (6 to 13 minutes)

Screenshots `05-case-evidence.png`, `06-case-returns.png`, `06-case-linked-accounts.png`, `07-case-notes.png`
(earlier layout).

Rank 1, score 99.99 (shown as 100.0), risk level High, suggested next step Hold. Every customer's detail is this one
page, **Investigation details**, whichever list it was opened from. Top to bottom:

- **Back link and pager.** "← Review queue" (it says "(filtered)" when the list was filtered) leads back to the list
  the reader came from; beside it the position in that list, with arrows to the previous and the next case.
- **Head.** The title is the case, CASE-260909-03245; under it the customer (W5401-C03245) and **Data as of 09 Sep
  2026**.
- **Progress and actions.** The steps Not started, In Review, Escalated, Closed with the current one marked (a case
  cleared from review skips Escalated), and at the right one button that names what can be done now (**Start
  review**, **Clear or escalate**, **Record the outcome**) and **Download case summary**.
- **Customer strip.** Five tiles that stay on every tab; each opens the tab that explains it. **Risk score** 100.0
  / 100, High, rank 1, with the queue's cut at 95.5 as a line on the bar; **Return rate** 41%, with the expected 20%
  as a line; **Returned of ordered** 12 / 29 units; **Refunded** INR 24,365, none of it on claims; **Linked
  accounts** None.
- **Five tabs.** **Evidence**, **Linked accounts**, **History**, **Notes** and **Returns**; Notes and Returns carry
  their counts.

The return-rate rule ranks this customer **553rd** (the review queue shows that rank with Model detail on): the rule
would never have shown this case.

**Evidence tab, top to bottom:**

- **What drives the score** (left). One line per group of evidence, each as the score the customer would have with a
  typical customer's values there. The score leans on **return timing**: that line reads "score 51.7 without it" and
  carries the chip **leaves the queue without it**; the other four groups have little or no effect. With Model
  detail on, each line adds its points and how many features it holds. Say the sentence in the panel's "i": these
  are not parts that add up. Under the bars, with Model detail on, **Analyst rules that would have fired**: two of
  the five legacy rules fire here (return rate above the training 90th percentile, refund ratio above it). The claim
  and link rules do not.
- **Observed patterns** (right). The patterns the run found for this customer, in orange, the one the score leans on
  most first, each with what it is a share of: late returns, 4 of 13 item-return lines. The neutral figures behind
  them are under **Other measures**, closed.
- **Return lines to check.** The headline counts the return lines that carry an observation, in lines and in money
  ("... of ... return lines carry an observation · INR ... of INR ... refunded"). An observation is something one
  line shows, not a finding: **Claim, no item back**; **Claim matched by a linked account**; **Late in the return
  window**; **After the window closed**. A chip is orange only when the run found the matching pattern for the
  customer, as it did for late returns here; a single observation is grey. Under it the SKUs with lines to check and
  the SKUs with nothing noted; **See the lines to check** opens the Returns tab filtered to those lines. Say: "The
  page points at the lines worth opening, and says how much money sits on them. It flags customers, never a line."
- **Investigation memo.** Without an API key the panel says **Memo unavailable. This deployment has no key for the
  drafting model.** and shows only the **Suggested next step** (Hold, a stated rule and not a model output); that is
  the designed behaviour, not an error. With a key set, each selected customer gets a drafted memo after
  the run finishes, with a summary, key evidence, alternative explanations and a recommended action, every
  sentence of which has to pass a gate that checks it against the case's own numbers before it is stored; drafts
  that fail twice are stored as unavailable with the reason. Either way the memo is labelled a draft and sits
  beside the evidence it was checked against.
- **Wardrobing indicator: possible** (beside the memo). Two occasion-wear items returned in the last quarter of
  their window and two quality complaints on styles other buyers do not complain about. Read the limitation in the
  panel's "i" aloud: the indicator cannot establish that an item was worn, and it is independent of the model score.

**Returns tab, top to bottom:**

- **Returned against expected.** Requested 12, Expected 5.7, Usual range 1.5 - 10.0, drawn on one scale with the
  pill **2.1× expected**, above the usual range: 12 units requested back of 29 bought on mature sale lines, where a
  customer buying the same products would be expected to request about 5.7. The expectation is built from what was
  bought, so a customer who buys fit-sensitive jeans is not punished for a jeans return rate. When a customer bought
  two or more sizes of one style in one order, a row here says how many units that was and how many were kept: the
  ordinary reason for a high return count. Under it, this customer's return rate against the mean of the ranked
  customers and against the heavy-returner line.
- **Orders and returns by month.** Order lines and return request lines side by side, month by month.
- **When in the return window.** Twenty boxes from delivery to the last day of the window with the requests made in
  each, the last quarter underlined: 4 of the 13 timed requests fall there. Under it, the **Reasons** as one bar.
- **Styles returned or claimed on.** The categories by share of this customer's requests, then each style with its
  category and its **Style reading**: what the style's own returns say about it over every buyer; the style name
  opens its page under Products / SKU. These are the styles the customer sent back, not the whole basket: the page
  does not break the expected figure down by product.
- **Return lines and Order lines.** Every return request line with its reason **code**, day in the return window,
  whether the item was received, the refund and its **Observation**; the chips **All** and **To check** switch
  between every line and the lines with an observation. Then the order lines the requests came from. No free text
  from the customer is shown anywhere.

**Linked accounts tab.** This customer has none: "No account shares two identifier types with this customer." Say:
"Links are shown only when the record supports them: a shared device, payment instrument or address, and only with
the evidence. We will see a ring in a minute."

**Notes tab and the decision panel.** The case is already **In Review**, opened by "Walkthrough reviewer" before
sign-in existed, so that entry carries an **unverified name** marker; entries written since say **(signed in)**. Notes
and decisions are one timeline, oldest first, append only, and each entry says which dataset it was written on. A
reviewer can add a note from the form at the foot of the tab (**Add note**); a note never moves the case.

The decision is behind the **action button** at the right of the progress steps. Press it and a panel titled
**Decision: CASE-...** opens at the right of the page, beside the evidence, which stays readable and scrollable. It
says who is acting and the suggested next step, and holds the note and the actions this person may take on this
case. A note is required with every action. On a case in review, six **reason chips** (Within policy, Product
issue, Household, Courier failure, Linked claims, Repeated claims) put a reason into the note with one press. Escape
or **Close** shuts the panel and records nothing. When an action is recorded the panel closes, a line under the head
says what was recorded and the progress steps show the new status; after a decision the same line offers **Next:
CASE-... →**, the next case of the list the reader came from. A viewer such as Priya sees the steps and a line saying
notes and decisions need the reviewer or approver role, with no button.

Now the decision, three ways:

- *Clear.* Signed in as Arjun (a reviewer), open a case that is **Not started** from the queue and press **Start
  review**; the panel opens with a ready note ("Opened for review"), press **Start review** in it: the line reads
  "Review started." and the status becomes In Review. Read the evidence, press **Clear or escalate**, press the
  chip **Within policy**, add what you saw and press **Clear case**. The case closes as cleared under Arjun's name;
  no second person is needed to leave an honest customer alone. Press **Next: CASE-... →** to show the queue being
  worked without going back to the list.
- *Escalate.* On that next case, **Start review**, then **Clear or escalate**: write "Timing evidence and linked
  claims; needs the investigation team" (or press **Linked claims**) and press **Escalate case**. The status becomes
  Escalated. Arjun is not offered the next step; his button now reads **Add a note**, and the line under the head
  and the panel both say: "Closing an escalated case needs the approver (lead) role." Say: "The analyst who read
  the evidence decides whether it goes further. What comes back is recorded by someone accountable for it."
- *Close.* Sign out and sign in as **Meera** (the lead). The bell in the header shows Arjun's escalation, and the
  review queue shows a band **Escalated, awaiting an outcome**. Open the case, press **Record the outcome**, write
  the outcome and press **Close: confirmed** (or **Close: not confirmed**). The last step reads Closed: confirmed
  and the Notes tab holds both names and times, and Arjun's bell tells him his case was closed. **Audit log** in the
  sidebar lists the three steps, newest first.

Press **Download case summary** at the top of the case: a plain-text hand-off with the evidence, every return
line with its status and refund, and the notes, for whoever acts on the decision.

Finish, back on the Evidence tab, with **If the threshold moved** (Model detail): drag the slider to show how many
customers the queue would hold at any score, and whether this customer would still be in it. It changes nothing on
the server.

### 4.4 A ring: W5401-C08645 (13 to 16 minutes)

Screenshots `06-case-linked-accounts.png` for a ring member, `04-queue-grouped.png` (earlier layout).

The screens call a ring a **coordinated group**; "ring" stays the word of the data model and of this story. Go back
to the queue (the back link at the top of the case), set **Group rows: By linked-account group** under **More
filters**, and open rank 4, W5401-C08645. Risk level **Critical** (selected and in a coordinated group), suggested
next step **Escalate**.

- The strip: 33 units requested back of 56 purchased, and **Linked accounts** 5, coordinated group, with a dot for
  each account, orange for the ones in the review queue. On the Returns tab: expected about 10.9, usual range 4.9 to
  16.8.
- **Observed patterns** on the Evidence tab: repeat claims (transaction claims on 4 of 34 return lines), linked
  claims, late returns, shares identifiers with 4 accounts. Under **Return lines to check**, the claim lines carry
  **Claim, no item back** and **Claim matched by a linked account**, in orange because both patterns hold for this
  customer.
- **Linked accounts tab: the group.** Five accounts joined by shared device and payment identifiers; **Accounts in
  the review queue** reads 4 of 5, and the fifth is ranked 1,228th and not in the queue. The graph draws every member
  (a node opens that account's case), a line for each pair that shares identifiers and a thick orange line with its
  number where their claims matched: **one matched claim**, two members claiming on the same style within days. The
  table **What the accounts share** under it has a row per account with the identifier types it shares, its own
  score and rank, its return rate and its matched claims. Say: "The ring is a pattern in the record, and the page
  shows the record." Point at the identifier columns: this ring shares payment instruments, as 29 of the 31 rings in
  this run do. A group that shares only an address and a device, the shape of a household, needs two matching claims
  or two members in the queue before it is called a coordinated group. Open W5401-C07084 to show the other side: a
  family at an address where parcels go missing, one matching claim, now labelled household and marked Hold
  (section 6).
- **Wardrobing indicator: elevated** (Evidence tab). Three late occasion-wear returns and occasion-wear units far
  above what this customer's other returns predict.

Compare with rank 3, W5401-C05428, whose ring has 3 of 5 members in the queue and one member with insufficient
history: the table still lists that member inside the group, as "not ranked", so the reviewer knows the fifth
account exists.

To show every group of the run, press **See the group in Cases** on the group panel (or the **Linked groups** tab of
Cases, or the account count in the queue's **Linked** column): the list of groups at the left, coordinated groups
first, each with its kind, its accounts and how many are in the review queue; for the chosen group a line saying why
it has its kind ("shares a device and a payment method · 1 matched claim · 4 of 5 accounts in the review queue"),
the same graph, the group's figures, the links between its accounts and its members with where each one's review
stands.

**The same ring last month (one minute).** Back on W5401-C08645, point at the line under the progress steps:
*earlier: confirmed after escalation on the 09 Aug 2026 dataset by Ravi.* Open the **History** tab (screenshot
`17-case-history.png`, earlier layout): a tile for each scored dataset with the score, whether the customer was in
the queue and how the review stood there (August: "Closed: confirmed after escalation, by Ravi"), and under the
tiles the table **What each dataset recorded**: rank 11 on 9 July, rank 4 on 9 August, rank 4 now; Escalate each
time; 26, 30 and 33 units requested back. The August review was opened and escalated by Asha and closed as confirmed
by Ravi: the **Notes** tab holds those entries, marked as written on the 09 Aug 2026 dataset. Say: "Next
month's export brings the same customers with the same identifiers, so the product remembers. But last month's
decision does not decide this month's evidence: the case is new again, with the decision on it." Then open
W5401-C05428 from the queue: its History shows it climbing from rank 38 to 23 to 3 while its August review, escalated by
Asha, waited for an outcome.

### 4.5 Products / SKU (16 to 19 minutes)

Screenshots `10-styles.png`, `08-styles-targeting.png`, `09-style-detail.png` (earlier layout).

Click **Products / SKU**. 37 styles; 6 carry a verdict, 31 read **Normal**. Three tiles lead the page, one for each
reading with the team that owns it: **Quality issue** (3 of 37 styles, Merchandising), **Customer-driven** (3 of 37,
Returns policy) and **Normal** (31 of 37); pressing a tile filters the list. Rows are styles, with their SKUs
inside; each has its reading, its **Returner-pattern priority** (Critical to Low), its return rate against similar
styles, the share of its returners who are in the review queue and its top reason. **Export** downloads the list as
CSV. The overall return rate, the categories that return most, the styles by priority and the share of returned
units that came from each style's top tenth of returners are in the closed section **Return rate by category** at
the foot of the page.

The panel **Two styles with similar return rates and different stories** picks the pair
automatically: a **Quality issue** style (many returns name a quality reason; owner Merchandising)
beside a **Customer-driven** style (an ordinary product returned by an unusual set of buyers, linked accounts
claiming on it within days of each other; owner Returns policy). Say: "Same return rate, opposite
action. One goes to the buying team, one goes to the returns-policy team, and the return-rate report cannot tell
them apart."

In this run the verdicts are: customer-driven for Brand_B Jacket BB-JKT-02, Brand_C Jeans BC-JNS-01 and Brand_D
Dress BD-DRS-03; quality issue for Brand_B T-shirt BB-TSH-01, Brand_D Dress BD-DRS-02 and Brand_D Jeans BD-JNS-02.

Press the **Customer-driven** tile and open BB-JKT-02:

- **Product or customer pattern.** A short reading with its supporting and contradictory signals, written by fixed
  rules from the numbers on the page; the panel's "i" says so. The style's returner-pattern priority is at its
  right.
- **Rate against similar styles** and **Reasons given.** The style's return rate against its category, the
  quality-reason share and the linked-claim share, each with the line at which its signal fires; then reason codes
  with unit and line counts. Here the transaction-claim group (item not received, missing parts, wrong item sent,
  empty package) is unusually large for a jacket.
- **Who returned it.** 72 of 529 returners are in the review queue (13.6 percent, against 6 to 8 percent on normal
  styles), 33 of them in a coordinated group; the table lists the customers who returned most lines first, and each
  opens their case page.
- Closed until asked for: **Sizes**, **Customer concentration** (how much of the style's returns came from its top
  1, 5 and 10 percent of returners), **When in the window**, **Scores of the returners**, **Return rate by month**
  (the style against its category) and **Evidence and SKUs** (the SKU drill-down with denominators).

### 4.6 Analytics: the evaluation (19 to 23 minutes)

Screenshots `12-evaluation.png`, `10-evaluation.png`, `11-evaluation-truth.png` (earlier layout).

Click **Analytics**: "Model validation on a labelled benchmark." This is Priya's page: what the queue costs and what
it rests on. The screen's word for the simulation's truth is **benchmark labels**, and for an abuser "labelled as
return abuse in the benchmark". Four tiles head the page: **Validation** (Model selected), **Final test** (passed),
**Precision at the 5% budget** (74.3%, return-rate rule 22.7%) and **Recall at the 5% budget** (66.6%, rule 20.4%),
and under them one line: "Benchmark result, not live performance: quote the gap to the rule, not the level." Three
panels are open; the rest are closed sections that start open while Model detail is on.

- **Customers labelled as return abuse reached, against alerts used.** Two curves on this very run, drawn from the
  simulation's truth, which the screens show only as marked benchmark figures: for every number of alerts, how many of
  W5401's 341 abusers each ranking catches and, in the sentence under the chart, how many of its 440 legitimate
  heavy returners it drags in. Move the pointer to 58 alerts: the model's first 58 catch 58 abusers and no honest
  heavy returner; the rule's first 58 catch 19 and review 39 honest heavy returners. With the pointer off the chart
  the sentence reads the full budget: at 284 alerts the model's queue holds 232 abusers and 18 honest heavy
  returners, the rule's 75 and 209.
- **Money behind the truth.** The Dashboard showed observed refunds. The functional review of this run
  (`reports/qa/2026-10-15/functional-review.md`) adds what only the simulation's truth can say: refunds paid on
  abusive return lines come to INR 23.7 lakh in the model's 284 against INR 8.0 lakh in the rule's 284. Say it as
  "the rule reviews more money, mostly honest money", and say that this figure comes from the truth, not a screen.
- **How often each ranking is right** (validation worlds, five percent budget), with **Who gets reviewed** under it:

  | Ranking | Precision | Recall | Honest heavy returners sent for review |
  |---|---|---|---|
  | Selected model | 74.3% (1,059 of 1,425) | 66.6% | 4.6% |
  | Analyst rulebook (reference) | 32.4% | 29.1% | 38.5% |
  | Return-rate rule | 22.7% (324 of 1,425) | 20.4% | 44.2% |

- **Stress tests: one setting changed per test.** The frozen models on benchmark datasets that took no part in
  training; diagnostic only. Point at it when the level is questioned: the gap to the rule is the result, not the
  percentage.
- **Final test** (in the section **By benchmark dataset**), run once on five held-out worlds: model 1,081 of 1,411
  alerts correct (76.6 percent); rule 307 of 1,411 (21.8 percent). Status: passed, as the tile at the top says.
- **Where the model is wrong.** 366 false positives on the validation worlds; 31 percent of them are honest heavy
  returners, 29 percent honest buyers of defective products. Say: "These are the people a reviewer will meet and
  clear. The page counts them rather than hiding them."
- **Style signals and wardrobing indicator (report only).** Targeting signal precision 19 of 19, quality signal
  precision 15 of 15 on validation worlds; wardrobing elevated precision 96 percent at 13 percent recall. Say
  "report only" each time: none of these fed the model selection.
- **Limits.** Read two: the model leans on two signals (claims and timing) and how sharply they separate is a
  setting of this simulation; 168 of 1,758 abusers on the validation worlds have too little history to be ranked
  at all.
- **Run manifest** at the bottom: experiment id, seeds, bundle ids, config hash, publishing commit. Say: "Every
  number on this page can be regenerated from these seeds."

### 4.7 Datasets: upload, score, view results (23 to 25 minutes)

Screenshots `02-datasets-and-runs.png`, `13-upload.png` (earlier layout).

Click **Datasets**. The page is three steps, named at its top with the current one marked: **1 Upload**, **2
Score**, **3 View results**. Uploading and scoring need the admin role (sign in as Admin to do it live; a reviewer
sees the datasets and the runs and a line saying so). Show, without necessarily doing it:

- **1. Upload a dataset.** A drop zone ("Drop the eight dataset files here") or the **Choose dataset files** picker,
  then the checklist of the eight **Required files** (manifest and seven tables), each marked needed, added or
  missing. **What each file must contain** opens the columns of every file. **Validate and register** sends them:
  validation runs on the server against the data contract; a snapshot that fails is rejected whole and the page
  lists every reason as a sentence, with the file, what is wrong, what to do about it and an example row.
- **2. Score.** **Scoring readiness** says whether the service is reachable, which scoring bundle is active, whether
  the scoring worker is running and how many runs are waiting. The table of registered datasets has **Score with the
  active bundle** on a dataset not scored yet and **Score again** on one that was (it asks first). While a run is
  going the page follows it stage by stage; scoring 10,000 customers took 13 seconds on this run. A run can be
  cancelled from the page while it is in progress.
- **3. View results.** Every run with its status, what it was scored with and its result (customers scored, cases
  in queue, coordinated groups among the linked groups); **View results** opens that run's review queue.

If you do register W5401 again, the server answers with the existing dataset (same manifest hash) and a new run
can be started with a fresh idempotency key; previous runs and notes stay. To do the upload live without waiting,
use a sample snapshot from `samples\` (`samples\README.md`): `01-ordinary-300` registers and scores in seconds, and
`05-rejected-orphan-line` shows a rejection, one orphan sales order line refused with rule F001 and nothing stored;
the page writes it as a sentence (one order line points to an order that is not in sales_order.csv or a SKU that is
not in sku_master.csv) with the rule id beside it. Afterwards `scripts/db_clear.py --world W7001N300 --yes` (or `arai db-clean` on a laptop)
removes that world again.

**A new month.** The table under **2. Score** lists W5401 once for each snapshot, latest first: **09 Sep 2026**,
**09 Aug 2026**, **09 Jul 2026** and so on back, the same 10,000-customer world exported month by month (9,502,
9,791 and 10,000 accounts in July, August and September as new customers sign up). Say: "Next month's export is not
a new world. It is the next snapshot of the same customers." The **Data as of** switcher in the header moves between
them. Go to the **Dashboard** and open **More** (screenshot `15-overview-history.png`, earlier layout): **Since the
previous dataset (09 Aug 2026)**: 249 customers are also in the previous queue, 35 are new to this one, 22 left it,
2 were closed on an earlier dataset (1 confirmed, 1 cleared). Click **New to the queue**: the review queue filters
to those 35, each marked "new" under its case; point at a row's status for "new to the queue since 09 Aug 2026
(rank ... then)". For the money question: in the simulation, 28 of those 35 are abusers and 8 of them first acted
after 9 August (offline, from the simulation's truth; `records/2026-10-16-monthly-snapshots.md`), not on screen.

---

## 5. Closing (one minute)

"Three things to take away. The queue is built from what customers return and when, not from how much, and on
these worlds that triples the share of reviews that find something while cutting honest heavy returners in the
queue from 44 percent to under 5. Every case shows its denominators, its expectation and the record behind each
link, so the lead who closes a case can disagree with the reviewer on the page. And everything here is simulated: the next
step is the same pipeline on a real month of returns, with the same evaluation page to say what changed."

---

## 6. Questions to expect

| Question | Answer |
|---|---|
| Is the score a probability that this customer is abusing returns? | No. It is a percentile against the training worlds. The page says so wherever the score appears, and no screen uses the words fraud, suspect, abuser or confidence: the Dashboard says "selected for review" and "in the review queue", and its help says a customer flagged for review is worth a look, not proven. |
| Why is every customer in the queue Critical or High? | Levels are anchored to the review budget: the queue is Critical (in a detected coordinated group, the data model's ring) and High (the rest of the queue), Medium is a score of 90 or above outside it, Low is the rest. Press the **Medium** or **Low** chip in the **Level** row, or switch **Show** to All customers, to see them. |
| What decides Escalate against Hold? | A stated rule over the results, printed in the "i" beside the **Next step** heading: selected and in a coordinated group, or with the wardrobing indicator elevated, is Escalate. It is not a model output and changes no rank. |
| Who decides a case? | The reviewer who opened it clears it or escalates it; a person with the approver role (the lead) closes an escalated case as confirmed or not confirmed. Each step is recorded under the person who signed in, with a note, and is listed in the Audit log. On a laptop and on the demonstration VM the people are the personas of the development login (AM-74); a real deployment signs in through Keycloak single sign-on, with roles from Keycloak groups (contract 1.17.0; RUNBOOK 2.6 rehearses it with a development realm). |
| Why is there no second approval any more? | It was removed at the owner's request when the screens were redrawn (AM-76): the analyst's clear or escalate is the decision, and the second step is the outcome a lead records after an escalation. The record of who did what is unchanged, and reviews written under the earlier workflow stay readable. |
| Is the money on the Dashboard a loss? | No. It is refunds paid to customers selected for review: the tile and the panel both say "all refunds paid to them, not the amount in question". **Review outcomes so far** counts only cases a person has closed, and gives no percentage below 30 decided cases. The figures against the benchmark's labels are in a separate panel under **More**, shown with Model detail on, and only because this world is simulated. |
| Does the model use phone numbers and email addresses? | No. Where a snapshot carries them, the links an analyst sees (the case's Linked accounts tab, coordinated groups, the Linked groups view of Cases) also use a shared phone or mailbox, any two shared identifier types out of five. The model reads the three order identifiers only; a test scores one snapshot with and without the contact columns and requires every score and rank to be equal (AM-79). |
| Where are email, phone and region? | They are optional columns of the data contract since amendment 1.2 (AM-78) and appear in the head of the case page and in the **All customers** view of Cases (which can be searched by them) for snapshots that carry them. W5401 was written before them, so its customers show none; with Model detail on, the case's head says they are not in this dataset. They are never model inputs. |
| Who controls access? | On the demonstration VM an admin does: each person signs in with their own account and password, and the admin adds people, sets roles and gives a first password in People & access (AM-81, RUNBOOK 8.5); the data is synthetic. In a real deployment Keycloak groups decide each person's role; ARAI reads them at every sign-in and never edits them. An admin's People & access page shows everyone who has signed in and where each role comes from, can disable a person or end their sessions at once (the **Manage** button on the person's row), and shows the append-only sign-in log (contract 2.0.0). |
| Where do the memos come from? | A drafting model called after the run, only when an API key is configured, with each draft checked against the case's own numbers before it is stored. Without a key the panel says so and shows only the suggested next step. |
| Why are the bundle ids different from the experiment record? | The manifest hashes the dependency lock and library versions as well as the code and seeds. Scores, ranks and selections reproduce exactly; the ids differ when the environment does. |
| Can this run on our data? | The data contract (manifest plus seven tables) is the interface; the pipeline, the evaluation page and the final-test discipline are the same. The results on this page are from a simulator and say nothing yet about real returns. |
| Why is this family not marked as a ring (on screen: a coordinated group)? (W5401-C07084) | Since contract 1.14.0 a group whose accounts share only an address and a device needs two matching claims or two members in the queue to be a ring. Family members at an address where parcels go missing can both claim "not received" on the same order within days for honest reasons; under the first rule 4 such families in this run were called rings. The revision was checked on the five validation worlds before it shipped (`records/2026-10-16-community-kind-rule-revision.md`); it gave up one real coordination group out of 183, whose member stays in the queue as Hold. |
| What happens next month? | The next export of the same customers registers as a new snapshot of the same world. Each snapshot is scored on its own; notes and earlier decisions stay with the customer; the queue marks who is new, who is back and who was decided before; the review starts afresh each month so last month's reading never decides this month's evidence. Different worlds or retailers are never linked. |
| Can we hand this list to our policy team? | Yes: **Export this view as CSV** on the queue (every row of the current filters, with refunds and who decided each case, no note text), and **Download case summary** on a case. |
| What happens when no model passes the gate? | The baseline return-rate ranking is served, the banner says why, the score column is relabelled a return-rate percentile, and the comparison views disappear. `tests/e2e/fallback_check.py` demonstrates it. |

---

## 7. Words to use and words to avoid

Use: selected for review, in the review queue, evidence, observation, pattern in the record, expectation,
denominator, draft memo, simulated world.

Avoid: fraudster, fraud score, suspect, confidence, proof, guilty, the model knows. The screens do not use them and
the demo should not either.

When you quote a screen, use the screen's words:

| The screen says | Not |
|---|---|
| flagged, of a customer only ("a customer flagged for review") | a flagged line, a flagged SKU, a flagged style: a return line carries an **observation**, a style has a **reading** |
| coordinated group | ring (the word of the data model, the API and this story) |
| Customer-driven (a style's reading) | Abuse target |
| Not started (a case's first status) | Open |
| labelled as return abuse in the benchmark; benchmark labels (Analytics, and the Dashboard's benchmark panel) | abuser; simulated truth |
| dataset; Data as of 09 Sep 2026 | snapshot, world (the words of the data model, the command line and this script's own account of the data) |

"Abusers" in this script's talking points is the speaker's shorthand for the benchmark's labelled customers when
reading the evaluation; it is never said of a customer in the queue.
