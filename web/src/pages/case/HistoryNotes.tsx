// The History tab (the same customer in every scored dataset, drawn) and the Notes tab (one timeline of notes and
// decisions, with the form to add a note).
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Case } from "../../api";
import { GateBadge } from "../../components/CustomerTable";
import { Badge, Info, Meter, Panel, ist, number, percent, plural, rupees, shortId, useModelDetail } from "../../components/ui";
import { kindLabel } from "./LinkedTab";
import { OUTCOME_LABEL, STATE_LABEL, snapshotDate } from "../../derive";

type HistoryEntry = Case["history"][number];

/** How the review stood on one dataset, in a few words. */
function reviewThere(h: HistoryEntry): string {
  const w = h.workflow;
  if (!w || w.state === "auto_logged") return "no review";
  if (w.state === "closed") return `Closed: ${w.outcome ? OUTCOME_LABEL[w.outcome] : "decided"}${w.decided_by ? `, by ${w.decided_by}` : ""}`;
  return `${STATE_LABEL[w.state]}${w.opened_by ? `, opened by ${w.opened_by}` : ""}`;
}

export function HistoryTab({ data }: { data: Case }) {
  const history = data.history;
  if (history.length < 2) {
    return (
      <Panel title="Score and review, dataset by dataset">
        <p className="muted">This is the only scored dataset. Later datasets of the same customers will be drawn here.</p>
      </Panel>
    );
  }
  const present = history.filter((h) => h.present);
  const queued = present.filter((h) => h.selected_for_review).length;
  return (
    <>
      <Panel
        title="Score and review, dataset by dataset"
        help="The same customer under the same identifier. Each tile is read from that dataset's own stored results; nothing is recomputed or carried between datasets. The review runs per dataset, so a decision on an earlier dataset does not decide this one. An orange bar: in the review queue on that date."
        aside={
          <span className="small">
            in {present.length} of {plural(history.length, "dataset")} / in the review queue on {queued}
          </span>
        }
      >
        <ol className="tiles case-history">
          {history.map((h) => (
            <li key={h.dataset_id} className={"tile" + (h.current ? " current" : "")}>
              <span className="tile-name">
                {snapshotDate(h.cutoff)}
                {h.current ? " (this dataset)" : ""}
              </span>
              {!h.present ? (
                <span className="tile-note">
                  not in this dataset
                  <Info text="The account did not exist yet at that cutoff." />
                </span>
              ) : (
                <>
                  <span className="tile-value">
                    {h.risk_score === null ? "no score" : h.risk_score.toFixed(1)}{" "}
                    <span className={"chip" + (h.selected_for_review ? " flag" : "")}>{h.selected_for_review ? "in queue" : h.rank ? "not in queue" : "not ranked"}</span>
                  </span>
                  <Meter value={h.risk_score === null ? null : h.risk_score / 100} tone={h.selected_for_review ? "flag" : "ink"} />
                  <span className="tile-note">
                    {reviewThere(h)}
                    {h.notes ? ` / ${plural(h.notes, "note")}` : ""}
                  </span>
                  {!h.current && (
                    <span className="tile-note">
                      <Link to={`/runs/${h.run_id}/customers/${data.customer.customer_id}`}>open this case there</Link>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      </Panel>
      <Panel title="What each dataset recorded">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Data as of</th>
                <th scope="col">Rank</th>
                <th scope="col">Next step</th>
                <th scope="col">Linked group</th>
                <th scope="col">
                  Returned of ordered
                  <Info text="Units requested for return over units bought on mature sale lines." />
                </th>
                <th scope="col">Refunded</th>
              </tr>
            </thead>
            <tbody>
              {present.map((h) => {
                const rate = h.mature_purchased_units ? (h.mature_requested_units ?? 0) / h.mature_purchased_units : null;
                return (
                  <tr key={h.dataset_id} className={h.current ? "current" : undefined}>
                    <th scope="row">{snapshotDate(h.cutoff)}</th>
                    <td className="num">{h.rank ? number(h.rank) : "not ranked"}</td>
                    <td>
                      <GateBadge gate={h.gate_outcome} />
                    </td>
                    <td>{h.community_kind ? <Badge text={kindLabel(h.community_kind)} tone={h.community_kind === "ring" ? "amber" : "gray"} /> : <span className="muted">none</span>}</td>
                    <td className="nowrap num">
                      <Meter inline value={rate} tone={h.current ? "accent" : "ink"} />
                      {percent(rate, 0)}
                      <small>
                        {h.mature_requested_units} / {h.mature_purchased_units} units
                      </small>
                    </td>
                    <td className="num">{h.refunded_inr === null ? <span className="muted">n/a</span> : rupees(h.refunded_inr) || "INR 0"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

const DECISIONS = new Set(["open", "clear", "escalate", "close", "request_approval", "approve", "reject"]);
type Entry = Case["reviews"][number];
/** Kinds that set their own reading, so the reading is part of the entry's name and not shown a second time. */
const OWN_READING = new Set(["clear", "escalate", "close"]);
/** An entry by what it did. A close says how it ended: the lead's reading is the outcome (confirmed as needs
 *  investigation, not confirmed as likely legitimate). The last three are rows of the earlier two-person workflow. */
function entryName(review: Entry): string {
  switch (review.kind) {
    case "open": return "Review started";
    case "clear": return "Cleared";
    case "escalate": return "Escalated";
    case "close": return review.disposition === "needs_investigation" ? "Closed: confirmed" : review.disposition === "likely_legitimate" ? "Closed: not confirmed" : "Closed: no outcome recorded";
    case "feedback": return "Feedback";
    case "request_approval": return "Escalated (approval requested)";
    case "approve": return "Closed: approved";
    case "reject": return "Closed: rejected";
    default: return "Note";
  }
}
/** Green for a confirmed outcome only; orange for an escalation; cleared and not confirmed stay grey. */
const entryTone = (review: Entry) =>
  review.kind === "close" && review.disposition === "needs_investigation" ? "green" : review.kind === "escalate" || review.kind === "request_approval" ? "amber" : "gray";

/** Which dataset a note was written on, against the one shown: said from the note's own dataset and cutoff. */
function writtenOn(review: Entry, data: Case, runId: string): string {
  if (!review.snapshot_cutoff) return review.dataset_id === data.dataset_id ? "written on this dataset" : "written on another dataset";
  const on = `written on the ${snapshotDate(review.snapshot_cutoff)} dataset`;
  if (review.dataset_id === data.dataset_id) return `${on} (${review.run_id === runId ? "this run" : "another run of this dataset"})`;
  const then = new Date(review.snapshot_cutoff).getTime();
  const now = new Date(data.cutoff).getTime();
  return Number.isNaN(then) || Number.isNaN(now) || then === now ? `${on} (another dataset)` : `${on} (${then < now ? "an earlier dataset" : "a later dataset"})`;
}

/** `form` is the add-note form, for a reader who may write; `recorded` says what was just saved. */
export function NotesTab({ data, runId, form }: { data: Case; runId: string; form?: ReactNode }) {
  const [detail] = useModelDetail();
  const n = data.reviews.length;
  return (
    <Panel
      title={n ? `${n} ${n === 1 ? "entry" : "entries"}, oldest first` : "No entry yet"}
      help="Notes and decisions in one line of time. Entries are append only and stay with this customer across runs and datasets; to correct one, add another. Each is recorded under the person who was signed in; entries from before sign-in existed carry a typed, unverified name. A filled dot is a decision that moved the case."
    >
      {n > 0 && (
        <ol className="case-notes">
          {data.reviews.map((review) => {
            const decision = DECISIONS.has(review.kind);
            return (
              <li key={review.review_id}>
                <span className="case-rail" aria-hidden="true">
                  <span className={"dot" + (decision ? " on" : "")} />
                  <i />
                </span>
                <div>
                  <Badge text={entryName(review)} tone={entryTone(review)} /> {!OWN_READING.has(review.kind) && <Badge text={review.disposition} tone="gray" />}{" "}
                  <span className="small">
                    {review.reviewer_name} {review.author.verified ? "(signed in)" : <Badge text="unverified name" tone="gray" />} / {ist(review.created_at)}
                  </span>
                  <p>{review.note}</p>
                  <small className="muted">
                    {writtenOn(review, data, runId)}
                    {detail ? ` / run ${shortId(review.run_id, 12)} / bundle ${shortId(review.model_id, 14)}` : ""}
                  </small>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {form}
    </Panel>
  );
}
