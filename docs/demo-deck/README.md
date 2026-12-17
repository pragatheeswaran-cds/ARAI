# Demo deck

The slide deck built from `docs/demo-script.md`: 21 slides, one HTML file per slide under `slides/`, in the order
`deck.json` lists. Each slide is a single `<section>` on a 1920 by 1080 canvas with inline styles and, as its last
child, an `<aside>` holding the speaker notes. The typefaces named in `deck.json` are Google Fonts (Source Serif 4
for headings, IBM Plex Sans for text); without them the slides fall back to Georgia and Arial.

Every number on the slides is what the workbench shows for the demonstration world W5401 scored on experiment 4
(run `run-ed95a0e2fd3e49a69d4d`, 15 Oct 2026). If the run is re-scored or the world changes, re-read the numbers from
the screens before presenting. Slide 4 is the optional cold open on the baseline rehearsal instance (`arai
baseline-rehearsal`, demo script section 1d); skip it if that instance is not running. Slide 20 needs W5401's July and August
snapshots and the August review outcomes (RUNBOOK section 4.1).

**Revised 17 Dec 2026** for the revamped screens (`main` at `3306f0e`). The text of the slides and the speaker notes
now use the names the screens use: Dashboard, Cases (Review queue, My cases, All customers, Linked groups), the case
page with its tabs, Products / SKU, Analytics, Datasets; Level and Next step for the queue's columns; coordinated
group for a ring on screen; Customer-driven for a style's reading; Not started, In Review, Escalated, Closed for a
case. Slide 12 (`workflow`) and the closing notes now tell the workflow of decision AM-76 (a reviewer clears or
escalates, a lead closes an escalated case) in place of the two-person approval they showed before. The layout,
order and numbers of the slides are unchanged, and `deck.json` needed no change. The hosted page has to be
republished from these files to show the revision.

The deck is presented from the hosted page (Claude Artifacts, "ARAI Demo Deck"), which also exports it as
PowerPoint or PDF. These files are the source of that page, kept here so the deck is versioned with the script.
