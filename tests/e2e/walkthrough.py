"""End-to-end walkthrough of the running application in a real browser (final-spec component 13, UI-AC-01/05).

Not part of `pytest`: it needs the local stack running with a scored run.

    uv run arai local                       # in one terminal
    uv run python tests/e2e/walkthrough.py  # in another

It walks sign-in -> Dashboard -> Datasets -> Cases (review queue) -> case (tabs, side-panel decision, next case, back
link) -> bulk actions -> the four Cases views and the old addresses that redirect to them -> Audit log -> history across
snapshots -> Products / SKU -> Analytics -> roles -> People & access, with the keyboard where the criterion asks for it,
checks that no page logs an error or shows private truth outside the Analytics page, and saves screenshots under
reports/ui/<date>/.

Updated to the new navigation on 2026-12-17 (the UI revamp: one Cases workspace, the case page's side panel, the
Datasets upload flow). Every selector and text below was read from web/src; the script has NOT been run since that
update, because it cannot be run on the development laptop. Expect to correct a selector or two on its first run.
Not covered: registering a dataset through the drop zone ("Score it now" shows only after a real upload, and this
script has never carried dataset files).
"""
from __future__ import annotations

import json
import re
import os
import sys
import time
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
DEMO_WORLD = sys.argv[2] if len(sys.argv) > 2 else "W5401"          # the demonstration world of the current experiment
OUT = Path(__file__).resolve().parents[2] / "reports" / "ui" / datetime.now().astimezone().date().isoformat()
OUT.mkdir(parents=True, exist_ok=True)
# the last entry is the per-customer label cell of the Analytics page's reveal, as the screens word it since the revamp
TRUTH_WORDS = ("y_abuse", "labelled as abusing returns", "really abusers", "deceptive", "temporary use return", "persona",
               "return abuse (benchmark label)")
ROWS = "main .panel table.cases-table tbody tr"                    # the case list of a Cases view (not the escalated band above it)
ACTION = ".case-bar-actions button[aria-haspopup='dialog']"         # the one action button of a case's head
MODEL_DETAIL = "label.detail-toggle input"                          # the top bar's Model detail switch
results, console_errors, failed_requests = [], [], []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append({"check": name, "ok": bool(ok), "detail": str(detail)})
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail) if detail else ""))


def main_text(page) -> str:
    """What the page says: its visible text, and the help it keeps behind the "i" buttons (their accessible names)."""
    main = page.locator("main")
    help_text = main.locator("button.info").evaluate_all("buttons => buttons.map(b => b.getAttribute('aria-label') || '')")
    return main.inner_text() + "\n" + "\n".join(help_text)


def settle(page) -> None:
    page.wait_for_timeout(150)                    # let the click start its request before waiting for the network to settle
    page.wait_for_load_state("networkidle")
    page.wait_for_function("!document.querySelector('main')?.innerText.includes('Loading...')", timeout=60000)


def shot(page, name: str) -> None:
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=True)


def nav(page, name: str):
    """A page of the sidebar. The Cases link also carries "N mine", so a name is matched from its start."""
    return page.locator("nav[aria-label='Main']").get_by_role("link", name=re.compile(rf"^{re.escape(name)}"))


def tab(page, label: str):
    """A tab of the Cases views or of a case; a tab's name ends with its count ("Notes3", "Review queue1,234")."""
    return page.get_by_role("tab", name=re.compile(rf"^{re.escape(label)}[\s\d,]*$"))


def field(scope, label: str):
    """The control inside the <label> whose text starts with `label`. Not get_by_label: that also matches the help
    buttons, whose accessible names are whole sentences."""
    return scope.locator("label").filter(has_text=re.compile(rf"^\s*{re.escape(label)}")).locator("select, input, textarea").first


def customer_of(link) -> str:
    """The customer a case link opens: a row names its case (CASE-yymmdd-nnnnn), the customer ID is in the address."""
    return link.get_attribute("href").split("/customers/")[1].split("?")[0]


def open_decision(page):
    """The decision form of a case: a side panel (role dialog, not modal) behind the one action button of the case's
    head. It closes when an action is recorded."""
    page.locator(ACTION).click()
    page.get_by_role("dialog").wait_for()
    return page.get_by_role("dialog")


def wait_action(page, label: str) -> None:
    """Wait until the head's action button offers `label`: the button is named after the state the case is in."""
    page.wait_for_function("label => document.querySelector(\".case-bar-actions button[aria-haspopup='dialog']\")?.innerText.trim() === label",
                           arg=label, timeout=15000)


def progress(page) -> str:
    """Where the case stands, as the head's progress steps say it: "Case progress: Not started"."""
    return page.locator("main .case-progress .steps").get_attribute("aria-label") or ""


def sign_in_as(page, name: str) -> None:
    """The development login (contract 1.16.0): sign out if someone is signed in, then choose `name` on the sign-in page."""
    if page.get_by_role("button", name="Sign out").count():
        page.get_by_role("button", name="Sign out").click()
    page.get_by_role("button", name=re.compile(rf"^{re.escape(name)}\b")).click()
    page.wait_for_function(f"document.body.innerText.includes('Signed in as') && document.body.innerText.includes('{name}')", timeout=15000)
    # the workspace reloads its runs after a sign-in; the Cases link points at a run once they are in (a network-idle wait
    # does not see requests made after the page's first load)
    page.wait_for_function("document.querySelector('nav a[href*=\"/runs/\"]') !== null", timeout=60000)
    settle(page)


with sync_playwright() as pw:
    # ARAI_BROWSER names a Chromium executable (a cloud container's pre-installed one); otherwise the machine's Edge is used
    executable = os.environ.get("ARAI_BROWSER")
    browser = pw.chromium.launch(executable_path=executable, headless=True) if executable else pw.chromium.launch(channel="msedge", headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = context.new_page()
    page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: console_errors.append(str(e)))
    page.on("response", lambda r: failed_requests.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    # ---- sign-in (contract 1.16.0): every action is recorded under the person who signed in
    page.goto(BASE + "/")
    page.wait_for_selector("text=Development login", timeout=15000)
    text = page.locator("main").inner_text()
    check("the sign-in page lists the development login's people with their roles",
          all(w in text for w in ("Asha", "Ravi", "Meera", "Arjun", "Priya", "Admin")) and "approver" in text and "viewer" in text, text[:120])
    shot(page, "00-sign-in")
    sign_in_as(page, "Admin")                              # Admin operates: registering and scoring are the admin's

    # ---- Dashboard (the analyst view: Model detail is off in a fresh browser)
    page.goto(BASE + "/")
    settle(page)
    check("root redirects to the Dashboard", page.url.endswith("/overview"), page.url)
    side_user = " ".join(page.locator(".side-user").inner_text().split())
    check("the sidebar says who is signed in and offers sign out",
          "Signed in as Admin" in side_user and page.get_by_role("button", name="Sign out").count() == 1, side_user)
    links = [" ".join(t.split()) for t in page.locator("nav[aria-label='Main'] a").all_inner_texts()]
    check("the sidebar lists the seven pages, with Cases in place of the five pages it merged",
          len(links) == 7 and all(any(link.startswith(name) for link in links) for name in
                                  ("Dashboard", "Cases", "Products / SKU", "Analytics", "Datasets", "Audit log", "People & access"))
          and not any(old in " ".join(links) for old in ("Risk Queue", "Investigations", "Customers", "Customer Profile", "Network Graph", "Configuration")),
          links)
    text = main_text(page)
    tiles = page.locator("main section.dash-tiles .tile")
    check("the Dashboard leads with five tiles",
          tiles.count() == 5 and all(w in text for w in ("Return rate", "Refunded", "In the review queue", "Not started", "Refunded to customers in the queue")),
          tiles.count())
    check("the Dashboard shows the refund funnel, the review outcomes, three cards and where to start",
          all(w in text for w in ("Refunds paid, by where the customer's review stands", "Review outcomes so far",
                                  "Risk level", "Case progress", "Patterns in the queue", "Start here")))
    extra = page.locator("main details.dash-extra")
    check("the rest of the Dashboard is one closed disclosure",
          extra.count() == 1 and not extra.evaluate("e => e.open") and extra.locator("summary").inner_text().strip().startswith("More:"))
    workbar = page.locator(".workbar").inner_text()
    check("the top bar carries the Data as of switcher and the queue's size",
          "Data as of" in workbar and page.locator("select[aria-label='Data shown']").count() == 1 and "Cases in queue" in workbar, workbar[:120])
    check("no truth on the Dashboard", not any(w in text.lower() for w in TRUTH_WORDS))
    shot(page, "01-overview")
    extra.locator("summary").click()
    check("the analyst view of the Dashboard leaves the model-and-rule comparison out", "Model and return-rate rule compared" not in main_text(page))
    page.locator(MODEL_DETAIL).check()
    settle(page)
    text = main_text(page)
    check("with model detail on, the Dashboard compares model and rule with neutral wording",
          "Model and return-rate rule compared" in text and "Selected by the model, not by the return-rate rule" in text and "caught" not in text.lower())
    page.locator(MODEL_DETAIL).uncheck()
    settle(page)

    # ---- Datasets: 1 Upload, 2 Score, 3 View results
    nav(page, "Datasets").click()
    settle(page)
    text = main_text(page)
    steps = [" ".join(t.split()) for t in page.locator("main nav.flow-steps a").all_inner_texts()]
    check("the Datasets page is titled Datasets and shows its three steps",
          page.locator("main h1").inner_text().strip() == "Datasets" and steps == ["1 Upload", "2 Score", "3 View results"]
          and all(w in text for w in ("1. Upload a dataset", "2. Score", "3. View results")) and "Upload & score" not in text, steps)
    check("the Datasets page lists the dataset and its run", DEMO_WORLD in text and "succeeded" in text and "scored" in text)
    check("the analyst view of the Datasets page leaves the manifest hash out", "Manifest hash" not in text)
    page.locator(MODEL_DETAIL).check()
    settle(page)
    check("with model detail on, the Datasets page shows the manifest hash",
          "Manifest hash" in page.locator("main table[aria-label='Registered datasets'] thead").inner_text())
    page.locator(MODEL_DETAIL).uncheck()
    settle(page)
    controls = " ".join(page.locator("main button, main a.button, main label.button").all_inner_texts()).lower()
    check("no training, refund, block or delete control exists", not any(w in controls for w in ("train", "refund", "block", "delete", "suspend")), controls[:120])
    drop = page.locator("main [data-testid='dropzone']")
    check("the upload step offers a drop zone and a file chooser",
          drop.count() == 1 and "Drop the eight dataset files here" in drop.inner_text() and "Choose dataset files" in drop.inner_text()
          and drop.locator("input[type=file]").count() == 1)
    check("upload refuses an incomplete file set before sending",
          page.get_by_role("button", name="Validate and register").is_disabled())
    required = page.locator("main ul[aria-label='Required files'] li")
    needed = " ".join(required.all_inner_texts())
    check("upload names the files it needs", required.count() == 8 and "manifest.json" in needed and "return_order_line.csv" in needed
          and "needed" in needed and "No file chosen yet" in main_text(page), required.count())
    shot(page, "02-datasets-and-runs")

    check("every scored run offers its results", page.get_by_role("link", name="View results", exact=True).count() >= 1)
    sign_in_as(page, "Ravi")                               # Ravi reviews and approves; he cannot register or score
    check("a reviewer sees no registration or scoring control",
          "Uploading and scoring datasets need the admin role" in main_text(page)
          and page.get_by_role("button", name="Validate and register").count() == 0
          and page.get_by_role("button", name="Score with the active bundle").count() == 0
          and page.get_by_role("button", name="Score again").count() == 0)

    # ---- Cases, the review queue, by keyboard: the workspace's queue is the newest run of the latest snapshot (AM-68)
    nav(page, "Cases").click()
    settle(page)
    main = page.locator("main")
    check("the Cases route carries the run", "/runs/run-" in page.url and page.url.endswith("/customers"), page.url)
    views = [" ".join(t.split()) for t in page.locator("main [role='tablist'][aria-label='Views'] [role='tab']").all_inner_texts()]
    check("Cases has four views and opens on the review queue",
          len(views) == 4 and all(view.startswith(name) for view, name in zip(views, ("Review queue", "My cases", "All customers", "Linked groups")))
          and tab(page, "Review queue").get_attribute("aria-selected") == "true", views)
    rows = page.locator(ROWS).count()
    check("queue opens on the review set", rows == 50 and "Load more" in main_text(page), rows)
    check("a case nobody opened reads Not started", "Not started" in main_text(page))
    # AM-80: the analyst view leaves the model's internals out until Model detail is switched on. A row is two lines at
    # most since the revamp (the case and who holds it), so only the width is asserted.
    tallest = max(page.locator(ROWS).nth(i).bounding_box()["height"] for i in range(rows)) if rows else 0
    wrap = page.locator("main .panel .tablewrap").first
    check("the queue table fits the page without scrolling sideways", rows > 0 and wrap.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), tallest)
    strip, context_text = page.locator(".runstrip").inner_text(), page.locator(".workbar .context").inner_text()
    check("the analyst view leaves out the return-rate rule and the run's identifiers",
          "Return-rate rule" not in page.locator("main .panel table.cases-table thead").inner_text()
          and not any(w in strip for w in ("Source", "Customers scored", "Queue threshold")) and "Run " not in context_text
          and main.locator("label", has_text="Model and return-rate rule").count() == 0, strip)
    shot(page, "03a-queue-analyst-view")
    page.locator(MODEL_DETAIL).check()
    settle(page)
    strip, context_text = page.locator(".runstrip").inner_text(), page.locator(".workbar .context").inner_text()
    bundle = " ".join(page.locator(".workbar .context button.info").evaluate_all("buttons => buttons.map(b => b.getAttribute('aria-label') || '')"))
    check("the top bar carries source, customers scored, run, bundle and cutoff with model detail on",
          "Source" in strip and "Customers scored" in strip and "Run " in context_text and "Bundle" in bundle and "Cutoff" in bundle, strip)
    check("queue shows the return-rate rule rank beside the model rank", "Return-rate rule" in page.locator("main .panel table.cases-table thead").inner_text())
    field(main, "Show").focus()
    page.keyboard.type("All")                              # keyboard: type-ahead to "All customers"
    settle(page)
    check("keyboard filter change updates the address", "show=all" in page.url, page.url)
    page.get_by_role("button", name=re.compile(r"^More filters")).click()     # the comparison is behind More filters
    field(main, "Model and return-rate rule").select_option("baseline_only")
    settle(page)
    body = page.locator("main .panel table.cases-table tbody").inner_text()
    check("comparison filter lists rule-only selections",
          "comparison=baseline_only" in page.url and "selected by the rule" in body and "Escalate" not in body and "Hold" not in body, body[:120])
    shot(page, "03-queue-rule-only")
    field(main, "Model and return-rate rule").select_option("all")
    field(main, "Show").select_option("review")
    settle(page)
    first_customer = customer_of(page.locator(ROWS + " a.link").first)
    field(main, "Search by customer ID, email or phone").fill(first_customer[-5:])
    page.keyboard.press("Enter")
    settle(page)
    check("search by identifier finds the customer",
          "search=" in page.url and page.locator(f"{ROWS} a.link[href*='/customers/{first_customer}']").count() >= 1, first_customer)
    check("queue shows no truth", not any(w in main_text(page).lower() for w in TRUTH_WORDS))
    shot(page, "04-queue-search")

    # ---- case: open with the keyboard, walk the tabs, append a note from the side panel
    page.locator(ROWS + " a.link").first.focus()
    page.keyboard.press("Enter")
    settle(page)
    check("case opens from the keyboard and remembers the list it came from",
          "/customers/" + first_customer in page.url and "from=" in page.url, page.url)
    text = main_text(page)
    strip_tiles = page.locator("main section.case-strip .tile")
    score_tile = strip_tiles.first.get_attribute("aria-label") or ""
    check("case shows the customer strip: score, return rate, returned of ordered, refunded, linked accounts",
          strip_tiles.count() == 5 and all(w in text for w in ("Risk score", "Return rate", "Returned of ordered", "Refunded", "Linked accounts")),
          strip_tiles.count())
    check("case has five tabs and opens on Evidence",
          all(tab(page, name).count() == 1 for name in ("Evidence", "Linked accounts", "History", "Notes", "Returns"))
          and tab(page, "Evidence").get_attribute("aria-selected") == "true")
    check("case shows the score, the next step and where the review stands with their caveats",
          "Suggested next step" in text and "not a model output" in text and progress(page).startswith("Case progress:")
          and "not a probability" in score_tile, progress(page))
    check("case breaks the score down without parts that add up", "What drives the score" in text and "not parts that add up" in text and "If the threshold moved" in text)
    page.locator(MODEL_DETAIL).uncheck()
    settle(page)
    text = main_text(page)
    check("the analyst view of a case draws what the score rests on, without the model's internals",
          "What drives the score" in text and ("raises the score" in text or "No score" in text or "No breakdown" in text)
          and "If the threshold moved" not in text and "Residual z" not in text and "bundle" not in text.lower(), text[:120])
    check("the analyst view of a case says evidence, not verdict", "fraud" not in text.lower() and "confidence" not in text.lower() and "proof" not in text.lower().replace("not proof", ""))
    shot(page, "05a-case-analyst-view")
    page.locator(MODEL_DETAIL).check()
    settle(page)
    text = main_text(page)
    check("case shows the memo only by status", "Investigation memo" in text and ("Memo unavailable" in text or "Summary" in text or "Being drafted" in text))
    check("case separates the wardrobing indicator", "Wardrobing indicator" in text and "cannot establish" in text)
    check("case says evidence, not verdict", "not a finding of misconduct" in text and "fraud" not in text.lower() and "confidence" not in text.lower())
    check("case shows no truth", not any(w in text.lower() for w in TRUTH_WORDS))
    shot(page, "05-case-evidence")
    for name, key in (("Returns", "tab=returns"), ("Linked accounts", "tab=linked"), ("History", "tab=history"), ("Notes", "tab=notes")):
        tab(page, name).focus()                            # a tab's name carries its count (Notes, Returns)
        page.keyboard.press("Enter")
        settle(page)
        check(f"case tab {name} opens from the keyboard", key in page.url and tab(page, name).get_attribute("aria-selected") == "true", page.url)
        text = main_text(page)
        if name == "Returns":
            check("the Returns tab sets requested against expected with the usual range",
                  "Returned against expected" in text and (all(w in text for w in ("Requested", "Expected", "Usual range")) or "No mature purchase yet" in text))
            check("return behaviour shows reason codes, never free text", "Reason code" in text or "No return request" in text)
            shown = page.get_by_role("group", name="Lines shown")
            if shown.count():
                head = page.locator("main table.case-lines thead")
                observation = head.count() == 0 or "Observation" in head.inner_text()
                shown.get_by_role("button", name=re.compile(r"^To check")).click()
                settle(page)
                lines = page.locator("main table.case-lines tbody tr").count()
                check("return lines carry observations, and the filter keeps the lines to check",
                      observation and "lines=check" in page.url and (lines > 0 or "No return line carries an observation." in main_text(page))
                      and shown.get_by_role("button", name=re.compile(r"^To check")).get_attribute("aria-pressed") == "true", lines)
                shown.get_by_role("button", name=re.compile(r"^All")).click()
                settle(page)
            else:
                check("return lines carry observations, and the filter keeps the lines to check", False, "no All / To check filter on this case")
        if name == "Linked accounts":
            check("the Linked accounts tab says what the accounts share", "What the accounts share" in text)
        if name == "History":
            check("the History tab reads dataset by dataset", "Score and review, dataset by dataset" in text)
        shot(page, f"06-case-{name.lower().replace(' ', '-')}")
    stamp = str(int(time.time()))
    panel = open_decision(page)
    check("the decision form is a side panel beside the evidence, not a modal",
          panel.get_attribute("aria-modal") == "false" and page.locator("main .case-page.deciding").count() == 1
          and panel.locator("h2").inner_text().startswith("Decision:"), panel.locator("h2").inner_text())
    panel.locator("select").select_option("unresolved")    # Your reading
    panel.locator("textarea").fill(f"Walkthrough note {stamp}: checked timeline and links.")
    panel.get_by_role("button", name="Add a note only").focus()
    page.keyboard.press("Enter")
    page.wait_for_function(f"document.querySelector('main').innerText.includes('Walkthrough note {stamp}')", timeout=15000)
    check("note appended under the signed-in reviewer, with its origin run",
          f"Walkthrough note {stamp}" in main_text(page) and "Ravi (signed in)" in main_text(page) and "(this run)" in main_text(page)
          and page.get_by_role("dialog").count() == 0)
    page.reload()
    settle(page)
    check("note persists after reload", f"Walkthrough note {stamp}" in main_text(page))
    shot(page, "07-case-notes")
    # the workflow, on stage: the reviewer who starts a review escalates the case himself; a lead closes it later with the
    # outcome. The case is one nobody has opened yet in this snapshot, so the opener is the signed-in reviewer himself: near
    # the foot of the first page of the customers new to this month's queue, which keeps it clear of the demo's own cases (the
    # ring W5401-C08645, W5401-C05428 and W5401-C07084 are repeat customers). With a single snapshot every queued customer
    # is new. It is the last row but one, so the list it was opened from still has a next case to go on to.
    run_path = page.url.split("/customers/")[0]
    page.goto(run_path + "/customers?show=review&state=new&history=new_in_queue")
    settle(page)
    fresh = page.locator(ROWS + " a.link")
    chosen = fresh.nth(max(0, fresh.count() - 2))
    refusal_case = customer_of(chosen)
    chosen.click()
    settle(page)
    check("a case nobody opened offers Start review and stands at Not started",
          page.locator(ACTION).inner_text().strip() == "Start review" and progress(page) == "Case progress: Not started", progress(page))
    panel = open_decision(page)
    check("starting a review comes with an opening note already written", panel.locator("textarea").input_value() == "Opened for review",
          panel.locator("textarea").input_value())
    panel.locator("textarea").fill(f"Walkthrough open {stamp}.")
    panel.get_by_role("button", name="Start review", exact=True).click()
    wait_action(page, "Clear or escalate")
    check("the started case is in review and the head now offers Clear or escalate",
          progress(page) == "Case progress: In Review" and "Review started" in main_text(page) and page.get_by_role("dialog").count() == 0, progress(page))
    panel = open_decision(page)
    panel.locator("textarea").fill(f"Walkthrough escalate {stamp}.")
    reasons = panel.get_by_role("group", name="Reasons, added to the note")
    reasons.get_by_role("button", name="Linked claims", exact=True).click()
    check("a case in review offers Clear case and Escalate case, and a reason chip writes into the note",
          panel.get_by_role("button", name="Clear case", exact=True).count() == 1 and panel.get_by_role("button", name="Escalate case", exact=True).count() == 1
          and reasons.get_by_role("button").count() == 6 and panel.locator("textarea").input_value().endswith("Linked claims.")
          and reasons.get_by_role("button", name="Linked claims", exact=True).get_attribute("aria-pressed") == "true", panel.locator("textarea").input_value())
    panel.get_by_role("button", name="Escalate case", exact=True).click()
    wait_action(page, "Record the outcome")
    next_case = page.locator("main .case-recorded a.button")
    check("after a decision the head says what was recorded and leads on to the next case",
          "Case escalated" in main_text(page) and next_case.count() == 1 and next_case.inner_text().strip().startswith("Next: CASE-"),
          next_case.inner_text() if next_case.count() else "no Next link")
    panel = open_decision(page)
    check("the reviewer who opened a case escalates it, and a lead is offered the outcome",
          progress(page) == "Case progress: Escalated" and panel.get_by_role("button", name="Close: confirmed", exact=True).count() == 1
          and panel.get_by_role("button", name="Close: not confirmed", exact=True).count() == 1, progress(page))
    shot(page, "07b-case-escalated")
    page.keyboard.press("Escape")
    back = page.locator("main a.button.back")
    pager = page.locator("main nav.pager")
    check("the case keeps the way back to its list and its place in it",
          "Review queue (filtered)" in back.inner_text() and "state=new" in (back.get_attribute("href") or "")
          and pager.count() == 1 and "in Review queue (filtered)" in pager.inner_text(), back.inner_text())
    if next_case.count():
        next_case.click()
        settle(page)
        check("Next opens the following case of the same list",
              "/customers/" in page.url and refusal_case not in page.url and "from=" in page.url and page.locator("main h1").inner_text().startswith("CASE-"), page.url)
    page.locator("main a.button.back").click()
    settle(page)
    check("the back link returns to the list the case was opened from",
          "/customers?" in page.url and "view=queue" in page.url and "state=new" in page.url and "history=new_in_queue" in page.url, page.url)

    # ---- bulk actions on the list: a decision on several cases asks once more on the page; nothing is sent here
    page.locator(ROWS + " input[type='checkbox']").first.check()
    bulk = page.get_by_role("region", name="Bulk actions")
    check("selecting a case offers Start review, Clear cases and Escalate cases",
          "1 case selected" in bulk.inner_text() and all(bulk.get_by_role("button", name=name, exact=True).count() == 1
                                                         for name in ("Start review", "Clear cases", "Escalate cases", "Deselect all")), bulk.inner_text()[:80])
    bulk.get_by_role("button", name="Clear cases", exact=True).click()
    check("a bulk action without a note is refused on the page", "A note is required with every action." in bulk.inner_text())
    bulk.locator("input").fill(f"Walkthrough bulk {stamp}: not sent.")
    bulk.get_by_role("button", name="Clear cases", exact=True).click()
    confirm = bulk.get_by_role("group", name="Confirm the bulk action")
    check("clearing several cases asks for confirmation on the page",
          "Clear 1 case as likely legitimate?" in confirm.inner_text() and confirm.get_by_role("button", name="Confirm", exact=True).count() == 1)
    confirm.get_by_role("button", name="Cancel", exact=True).click()
    bulk.get_by_role("button", name="Deselect all", exact=True).click()
    check("cancelling and deselecting leaves nothing pending", page.get_by_role("region", name="Bulk actions").count() == 0)

    # ---- the four views of Cases, and the addresses of the pages they replaced
    tab(page, "My cases").click()
    settle(page)
    mine = " ".join(page.locator("nav[aria-label='Main'] .nav-count").inner_text().split()) if page.locator("nav[aria-label='Main'] .nav-count").count() else ""
    check("My cases lists the case this reviewer holds, and the sidebar counts it",
          "view=mine" in page.url and page.locator(f"{ROWS} a.link[href*='/customers/{refusal_case}']").count() == 1
          and page.locator("main [aria-label='My active cases']").count() == 1 and re.match(r"\d+ mine", mine) is not None, mine)
    shot(page, "20-cases-mine")
    tab(page, "All customers").click()
    settle(page)
    check("All customers lists every customer, with search and without bulk selection",
          "view=all" in page.url and page.locator(ROWS).count() == 50 and page.locator(ROWS + " input[type='checkbox']").count() == 0
          and main.locator("label", has_text="Search by customer ID, email or phone").count() == 1, page.url)
    tab(page, "Linked groups").click()
    settle(page)
    text = main_text(page)
    check("Linked groups shows the groups, the chosen group's graph and figures, and its members",
          "view=groups" in page.url and all(w in text for w in ("Groups (", "Group figures", "Links between the accounts", "Members"))
          and page.locator("main svg.network").count() == 1, page.url)
    kinds = [k.strip() for k in page.locator("main .groups-list tbody .badge").all_inner_texts()]
    check("a group of accounts with matched claims is called a coordinated group, never a ring",
          "coordinated group" in kinds and "ring" not in kinds, sorted(set(kinds)))
    shot(page, "21-cases-linked-groups")
    page.locator("main table.members-table a.link").first.click()
    settle(page)
    check("a group member opens its case, which leads back to Linked groups",
          "/customers/" in page.url and "from=view%3Dgroups" in page.url and "Linked groups" in page.locator("main a.button.back").inner_text(), page.url)
    page.locator("main a.button.back").click()
    settle(page)
    check("the back link returns to the group", "view=groups" in page.url and "group=" in page.url, page.url)
    tab(page, "Review queue").click()
    settle(page)
    check("Review queue is the view without a name in the address", page.url.endswith("/customers"), page.url)
    redirected = {}
    for old in ("investigations", "profiles", "network"):
        page.goto(f"{run_path}/{old}")
        settle(page)
        redirected[old] = page.url.split("/runs/")[-1]
    page.goto(f"{run_path}/profiles/{first_customer}")
    settle(page)
    redirected["profiles/<id>"] = page.url.split("/runs/")[-1]
    check("the old addresses of Investigations, Customers, Customer Profile and Network Graph redirect into Cases",
          redirected["investigations"].endswith("/customers?view=mine") and redirected["profiles"].endswith("/customers?view=all")
          and redirected["network"].endswith("/customers?view=groups") and redirected["profiles/<id>"].endswith("/customers/" + first_customer), redirected)
    page.goto(f"{run_path}/customers/{first_customer}?tab=linked+accounts")
    settle(page)
    check("an old link to a case tab still opens that tab", tab(page, "Linked accounts").get_attribute("aria-selected") == "true")

    # ---- Audit log: the two workflow actions just recorded
    nav(page, "Audit log").click()
    settle(page)
    log = page.locator("main table.audit-log tbody tr", has=page.locator(f"a[href*='/customers/{refusal_case}']"))
    logged = " ".join(log.all_inner_texts())
    check("the Audit log shows who started the review and who escalated the case",
          page.url.endswith("/audit") and page.locator("main h1").inner_text().strip() == "Audit log"
          and log.count() >= 2 and "Review started" in logged and "Escalated" in logged and "Ravi" in logged, log.count())
    shot(page, "22-audit-log")

    # ---- history across monthly snapshots of the same world (contract 1.15.0; RUNBOOK 4.3 loads the July and August snapshots)
    nav(page, "Dashboard").click()
    settle(page)
    page.locator("main details.dash-extra > summary").click()      # the comparison with the previous dataset is behind "More: ..."
    text = main_text(page)
    check("the Dashboard compares the queue with the previous snapshot of the same world",
          "Since the previous dataset (09 Aug 2026)" in text and "Also in the previous queue" in text and "New to the queue" in text)
    shot(page, "15-overview-history")
    queue_href = page.locator("nav[aria-label='Main'] a[href$='/customers']").get_attribute("href")
    page.goto(BASE + queue_href + "?history=decided_before")
    settle(page)
    text = main_text(page)
    check("the history filter finds the customers decided on an earlier snapshot",
          page.locator(f"{ROWS} a.link[href*='/customers/W5401-C08645']").count() >= 1 and page.locator(f"{ROWS} a.link[href*='/customers/W5401-C07084']").count() >= 1
          and "earlier: confirmed" in text and "earlier: cleared" in text
          and "confirmed after escalation on the 09 Aug 2026 dataset by Ravi" in text and "cleared on the 09 Aug 2026 dataset by Meera" in text, text[:120])
    shot(page, "16-queue-history")
    page.goto(BASE + queue_href + "/W5401-C08645?tab=history")
    settle(page)
    text = main_text(page)
    check("a case decided last month comes back as this month's own case, with the decision shown on it",
          "earlier: confirmed after escalation on the 09 Aug 2026 dataset by Ravi" in text and "this dataset's review starts on" in text)
    check("the history tab shows the customer in every snapshot of the world",
          all(d in text for d in ("09 Jul 2026", "09 Aug 2026", "09 Sept 2026")) and "Score and review, dataset by dataset" in text
          and "What each dataset recorded" in text and "Closed: confirmed after escalation" in text)
    shot(page, "17-case-history")
    tab(page, "Notes").click()
    settle(page)
    check("notes follow the customer and say which snapshot they were written on", "written on the 09 Aug 2026 dataset" in main_text(page),
          tab(page, "Notes").inner_text())
    tab(page, "History").click()
    settle(page)
    page.get_by_role("link", name="open this case there").nth(1).click()
    settle(page)
    check("the history links to the same customer in an earlier snapshot, where its review stays decided",
          "W5401-C08645" in main_text(page) and progress(page).startswith("Case progress: Closed") and queue_href.split("/")[2] not in page.url,
          progress(page) + " " + page.url)
    page.goto(BASE + queue_href)                   # back to the latest snapshot's run for the rest of the walkthrough
    settle(page)

    # ---- Products / SKU
    nav(page, "Products / SKU").click()
    settle(page)
    text = main_text(page)
    styles = page.locator("main .panel table tbody tr").count()
    check("style list has every style with a reading and its owner",
          styles == 37 and "Returners in the review queue" in text and "Owner:" in text and "Reading" in text, styles)
    check("the headline pair sets a quality style beside a customer-driven one", "different stories" in text)
    lead = [" ".join(t.split()) for t in page.locator("main .tiles.n3 .tile .tile-name").all_inner_texts()]
    chips = page.get_by_role("group", name="Reading").get_by_role("button", name=re.compile(r"^(All|Mixed / uncertain|Not enough data|No returns) \d"))
    check("the style list leads with three tiles, then chips and a search box",
          lead == ["Quality issue", "Customer-driven", "Normal"] and chips.count() == 4 and page.get_by_placeholder("Style id, name or SKU").count() == 1
          and "Abuse target" not in text, lead)
    page.get_by_role("button", name=re.compile(r"^Customer-driven:")).click()
    settle(page)
    targeting = page.locator("main .panel table tbody tr").count()
    check("a tile narrows the style list", "state=targeting" in page.url and 0 < targeting < 37, targeting)
    shot(page, "08-styles-targeting")
    style_id = page.locator("main .panel table tbody tr small .mono").first.inner_text().strip()
    page.get_by_placeholder("Style id, name or SKU").fill(style_id)
    settle(page)
    found = page.locator("main .panel table tbody tr").count()
    check("search finds a style by its id", "q=" in page.url and 1 <= found <= targeting and style_id in page.locator("main .panel table tbody").inner_text(), found)
    page.get_by_placeholder("Style id, name or SKU").fill("")
    settle(page)
    page.locator("main .panel table tbody tr a.link").first.click()
    settle(page)
    text = main_text(page)
    folds = page.locator("main details.fold")
    check("style detail leads with the reading, the rate, the reasons and who returned it, and keeps the rest closed",
          all(w in text for w in ("Product or customer pattern", "Rate against similar styles", "Reasons given", "Who returned it",
                                  "Sizes", "Customer concentration", "When in the window", "Scores of the returners", "Return rate by month", "Evidence and SKUs"))
          and folds.count() == 6 and folds.evaluate_all("all => all.filter(d => d.open).length") == 0, folds.count())
    page.locator("main details.fold > summary", has_text="Evidence and SKUs").click()
    check("the SKU drill-down opens on request", "Catalog price" in main_text(page) and "Size / colour" in main_text(page))
    check("style page never clears or condemns a customer", "never clears a customer" in text)
    shot(page, "09-style-detail")
    page.locator("main .panel table a.link[href*='/customers/']").first.click()
    settle(page)
    check("style links through to a customer case", "/customers/" in page.url)
    page.go_back()
    settle(page)
    check("browser back returns to the style", "/styles/" in page.url, page.url)

    # ---- Analytics, the only place truth appears
    nav(page, "Analytics").click()
    settle(page)
    page.locator(MODEL_DETAIL).uncheck()                   # the analyst view: the background sections are closed
    settle(page)
    text = main_text(page)
    folds = page.locator("main details.fold")
    check("the analyst view of Analytics is four tiles and closed sections",
          page.locator("main .tiles.n4 .tile").count() == 4 and "Precision at the 5% budget" in text and "Recall at the 5% budget" in text
          and folds.count() >= 8 and folds.evaluate_all("all => all.filter(d => d.open).length") == 0
          and page.get_by_role("button", name="Reveal benchmark labels").count() == 0, folds.count())
    shot(page, "10a-evaluation-analyst-view")
    page.locator(MODEL_DETAIL).check()                     # model detail opens every section
    settle(page)
    text = main_text(page)
    check("evaluation shows selection separately from the final test", "Validation" in text and "Final test" in text and "passed" in text.lower())
    check("evaluation lists rule, references and every candidate", all(w in text for w in (
        "Return-rate rule (baseline)", "Analyst rulebook", "Volume-only model", "Logistic regression", "Boosted trees, 15 leaves",
        "Isolation forest, 256 samples")))
    check("evaluation shows the error account and the calibration disclosure", "share of false positives" in text and "difficulty target check" in text)
    check("evaluation discloses the timing dependence", "without any timing feature" in text)
    check("evaluation leads with both dependences and says how honest repeat claimants are treated",
          "without the claim features" in text and "quote the gap to the rule" in text
          and any(phrase in text for phrase in ("are a gate group", "the gate has no check for them", "the gate checks this group")))
    check("evaluation shows honest-group review rates and the stress worlds",
          "Two or more genuinely failed deliveries" in text and "Reviewed by the model" in text
          and "per-account action rate x0.5" in text and "per-account action rate x2" in text)
    check("the scorecard shows every gate group of the experiment",
          all(heading in text for heading in ("Heavy returners reviewed", "Household members reviewed", "Repeat genuine claimants reviewed")))
    check("truth is hidden until asked for", "Reveal benchmark labels" in text and "return abuse (benchmark label)" not in text)
    check("evaluation draws the hero curves with the budget marker and the run manifest",
          "Customers labelled as return abuse reached, against alerts used" in text and "Run manifest" in text
          and ("dotted marker: the review budget of" in text or "not on the benchmark dataset" in text))
    shot(page, "10-evaluation")
    page.get_by_role("button", name="Reveal benchmark labels").click()
    page.wait_for_function("document.querySelector('main').innerText.includes('return abuse (benchmark label)')", timeout=90000)
    text = main_text(page)
    check("truth reveal is labelled as simulation and compares both rankings",
          "generated by simulation" in text and "Selected by the model in the current run, and labelled as return abuse" in text
          and "Selected by the return-rate rule in the current run, and labelled as return abuse" in text)
    shot(page, "11-evaluation-truth")

    # ---- deep link and an unknown page
    page.goto(page.url)
    settle(page)
    check("a deep link opens the page it names", "/experiments/" in page.url and page.locator("main h1").inner_text().strip() == "Analytics", page.url)
    page.goto(BASE + "/runs/run-does-not-exist/customers")
    settle(page)
    check("an unknown run shows a truthful error, not an empty list", "Error code" in main_text(page), main_text(page)[:80])
    page.goto(BASE + "/nowhere")
    check("unknown page offers the Dashboard", "Unknown page" in main_text(page) and page.get_by_role("link", name="Go to the Dashboard").count() == 1)

    # ---- roles (contract 1.16.0): what a reviewer without the approver role and an admin may do on the same case
    sign_in_as(page, "Arjun")
    page.goto(run_path + "/customers/" + refusal_case)
    settle(page)
    offered = page.locator(ACTION).inner_text().strip()
    panel = open_decision(page)
    check("a reviewer without the approver role is not offered the outcome of an escalated case",
          "Closing an escalated case needs the approver (lead) role" in main_text(page) and offered == "Add a note"
          and panel.get_by_role("button", name="Close: confirmed", exact=True).count() == 0, offered)
    page.keyboard.press("Escape")
    check("only an admin is offered People & access", nav(page, "People & access").count() == 0)
    sign_in_as(page, "Admin")
    page.goto(run_path + "/customers/" + refusal_case)
    settle(page)
    check("an admin reads the case but does not review it",
          "you can read this case" in main_text(page) and page.locator(ACTION).count() == 0 and page.get_by_role("button", name="Add a note only").count() == 0)
    shot(page, "18-case-admin-reads")

    # ---- people and access (contract 2.0.0): who signed in, their roles and where they come from, and the sign-in log
    nav(page, "People & access").click()
    settle(page)
    people = main_text(page)
    check("People & access lists the people with their roles and where they come from",
          all(name in people for name in ("Ravi", "Arjun", "Admin")) and "development list" in people and "Roles are not edited in ARAI" in people)
    check("the sign-in log shows the sign-ins", "Sign-in log" in people and "sign in" in people)
    buttons = page.locator("main table.people tbody tr").evaluate_all("rows => rows.map(row => Array.from(row.querySelectorAll('button')).map(b => b.innerText.trim()))")
    check("a person's row offers one Manage button at most", len(buttons) > 0 and all(row in ([], ["Manage"]) for row in buttons), buttons)
    arjun_row = page.locator("main table.people tbody tr", has_text="Arjun").first
    arjun_row.get_by_role("button", name="Manage Arjun").click()
    manage = page.get_by_role("group", name="Manage Arjun")
    check("Manage offers what may be done to the person", manage.get_by_role("button", name="Disable", exact=True).count() == 1, manage.inner_text())
    manage.get_by_role("button", name="Disable", exact=True).click()
    check("disabling asks first and says what it does", "Disable Arjun?" in main_text(page) and "Ends every session now" in main_text(page))
    page.get_by_role("button", name="Cancel", exact=True).click()
    check("cancelling changes nothing", "Ends every session now" not in main_text(page) and arjun_row.get_by_text("active", exact=True).count() == 1)
    shot(page, "19-people-and-access")

    # ---- narrow screen
    page.set_viewport_size({"width": 420, "height": 900})
    page.goto(BASE + "/overview")
    settle(page)
    overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("no horizontal page scroll on a phone-width screen", overflow <= 2, overflow)
    shot(page, "12-overview-narrow")

    # the unknown run's 404s are the refusals this walkthrough asks for (a 409 on /reviews is kept from the earlier staged
    # second-reviewer refusal, which the single-reviewer workflow no longer produces)
    # plus the curves refused for a run on an earlier snapshot, whose customers had acted less than the published truth says
    # and the first look for a session, before anyone signed in
    expected_failures = [r for r in failed_requests if "run-does-not-exist" in r or (r.startswith("409 ") and (r.endswith("/reviews") or "/curves?" in r))
                         or (r.startswith("401 ") and r.endswith("/api/v1/me"))]
    unexpected = [r for r in failed_requests if r not in expected_failures]
    check("no unexpected failed request", not unexpected, unexpected[:3])
    real_errors = [e for e in console_errors if "run-does-not-exist" not in e and "404" not in e and "409" not in e and "401" not in e]
    check("no console error", not real_errors, real_errors[:3])
    browser_version = browser.version
    browser.close()

passed = sum(r["ok"] for r in results)
(OUT / "walkthrough-result.json").write_text(json.dumps({"base": BASE, "browser": ("chromium " if os.environ.get("ARAI_BROWSER") else "msedge ") + browser_version, "checks": results,
                                                         "passed": passed, "failed": len(results) - passed}, indent=2) + "\n", encoding="utf-8")
print(f"{passed} of {len(results)} checks passed; screenshots in {OUT}")
sys.exit(0 if passed == len(results) else 1)
