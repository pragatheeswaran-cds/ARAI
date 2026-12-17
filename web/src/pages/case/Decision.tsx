// Recording on a case: the side panel, the decision form inside it, and the note form of the Notes tab. Every action is
// appended under the signed-in person with a note and its own idempotency key; nothing here reaches an order or a refund.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ApiError, api, newKey, type Case, type Disposition, type ReviewKind } from "../../api";
import { useSession } from "../../App";
import { ErrorBox, Info } from "../../components/ui";
import { GATE_LABEL } from "../../derive";

/** A panel at the right of the page, so the evidence stays readable and scrollable beside it (a sheet across the bottom
 *  on a phone). It is not modal: focus moves in when it opens, Tab leaves it for the page, Escape or Close shuts it, and
 *  focus goes back where it was. */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (box.current?.querySelector<HTMLElement>("textarea") ?? box.current?.querySelector<HTMLElement>("button"))?.focus();
    return () => before?.focus();
  }, []);
  const keys = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose();
  };
  return (
    <div className="case-sidepanel" role="dialog" aria-modal="false" aria-labelledby={titleId} ref={box} onKeyDown={keys}>
      <div className="panel-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
      {children}
    </div>
  );
}

/** The kinds this screen writes; the list still shows the kinds of the earlier two-person workflow. */
type ActionKind = Exclude<ReviewKind, "request_approval" | "approve" | "reject">;
type Customer = Case["customer"];

/** Whether the signed-in person opened this case: by user id (contract 1.16.0); an open written before sign-in existed has only its typed name. */
export function openedByMe(w: Customer["workflow"], me: { user_id: string; display_name: string }): boolean {
  return w.opened_by_user_id ? w.opened_by_user_id === me.user_id : !!w.opened_by && w.opened_by === me.display_name;
}

/** What the head's button offers for the state the case is in; the panel it opens holds every action. */
export function actionLabel(c: Customer, decide: boolean): string {
  if (!c.selected_for_review) return "Agree or disagree";
  const state = c.workflow.state;
  if (state === "in_review") return "Clear or escalate";
  if (state === "escalated") return decide ? "Record the outcome" : "Add a note";
  return state === "closed" ? "Reopen case" : "Start review";
}

/** What was just recorded, in words, for the line under the head. */
export const RECORDED: Record<string, string> = {
  open: "Review started",
  clear: "Case cleared",
  escalate: "Case escalated",
  close: "Outcome recorded, case closed",
  feedback: "Feedback recorded",
  note: "Note added",
};

const READINGS: [Disposition, string][] = [
  ["needs_investigation", "Needs investigation"],
  ["likely_legitimate", "Likely legitimate"],
  ["unresolved", "Unresolved"],
];
const READING_HELP = "How you read the case as you write. It is stored with a note and with the start of a review; it never moves the case. Clear, Escalate and the two outcomes set their own reading.";

/** Reasons a reviewer can put into the note with one press. The API has no reason-code field, so a reason is only text in the note. */
export const REASONS = ["Within policy", "Product issue", "Household", "Courier failure", "Linked claims", "Repeated claims"];
const sentence = (reason: string) => reason + ".";

/** The reading, for the actions that store the one chosen here (a note, the start of a review). */
function Reading({ value, onChange }: { value: Disposition; onChange: (value: Disposition) => void }) {
  const id = useId();
  return (
    <div className="case-field">
      <span>
        <label htmlFor={id}>Your reading</label>
        <Info text={READING_HELP} />
      </span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as Disposition)}>
        {READINGS.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The decision form, shown in the side panel the head's action button opens. `onDone` is told what was recorded. */
export function Decision({ data, runId, onDone }: { data: Case; runId: string; onDone: (kind: string) => void }) {
  const { me, can } = useSession();
  const w = data.customer.workflow;
  const selected = data.customer.selected_for_review;
  const opening = selected && (w.state === "new" || w.state === "closed" || w.state === "auto_logged");
  const deciding = selected && w.state === "in_review";
  const [disposition, setDisposition] = useState<Disposition>("needs_investigation");
  // starting a review needs a note like every action: a ready one, which can be edited
  const [note, setNote] = useState(opening ? (w.state === "closed" ? "Reopened for review" : "Opened for review") : "");
  const [busy, setBusy] = useState<ActionKind | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const decide = can("decide");
  const act = async (kind: ActionKind, override?: Disposition, text?: string) => {
    const body = text ?? note.trim();
    if (!body) {
      setError(new ApiError(422, { error_code: "note_required", message: "A note is required with every action.", request_id: "", details: [] }));
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      await api.appendReview(runId, data.customer.customer_id, { kind, disposition: override ?? disposition, note: body, idempotency_key: newKey() });
      onDone(kind);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, null));
    } finally {
      setBusy(null);
    }
  };
  const has = (reason: string) => note.includes(sentence(reason));
  const toggle = (reason: string) =>
    setNote((current) => (current.includes(sentence(reason)) ? current.replace(sentence(reason), "").replace(/ {2,}/g, " ").trim() : (current.trim() ? current.trim() + " " : "") + sentence(reason)));
  const gate = data.customer.gate_outcome;
  return (
    <>
      <p className="small">
        Acting as <strong>{me.display_name}</strong>
        <Info text="Start review takes the case into review. Clear case closes it as likely legitimate. Escalate case hands it to the investigation team; a lead later closes it with their outcome, confirmed or not confirmed. Every action is appended, never edited. None of these approves, refuses or reverses a return or a refund." />
        {gate ? (
          <>
            {" "}
            / Suggested next step: <strong>{GATE_LABEL[gate]}</strong>
          </>
        ) : null}
      </p>
      <form
        className="case-decision"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
        }}
      >
        {deciding && (
          <div className="rowline case-reasons" role="group" aria-label="Reasons, added to the note">
            {REASONS.map((reason) => (
              <button key={reason} type="button" className="chip" aria-pressed={has(reason)} onClick={() => toggle(reason)}>
                {reason}
              </button>
            ))}
          </div>
        )}
        <label>
          Note (required with every action)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} rows={4} placeholder="What you looked at and why" />
        </label>
        {selected ? (
          <>
            {opening && (
              <div className="case-actions">
                <Reading value={disposition} onChange={setDisposition} />
                <button type="button" className="primary" disabled={busy !== null} onClick={() => act("open")}>
                  {w.state === "closed" ? "Reopen case" : "Start review"}
                </button>
              </div>
            )}
            {deciding && (
              <div className="case-actions equal">
                <button type="button" disabled={busy !== null} onClick={() => act("clear", "likely_legitimate")}>
                  Clear case
                </button>
                <button type="button" disabled={busy !== null} onClick={() => act("escalate", "needs_investigation")}>
                  Escalate case
                </button>
              </div>
            )}
            {w.state === "escalated" && decide && (
              <div className="case-actions equal">
                <button type="button" disabled={busy !== null} onClick={() => act("close", "needs_investigation")}>
                  Close: confirmed
                </button>
                <button type="button" disabled={busy !== null} onClick={() => act("close", "likely_legitimate")}>
                  Close: not confirmed
                </button>
              </div>
            )}
            {w.state === "escalated" && !decide && <p className="small">Closing an escalated case needs the approver (lead) role.</p>}
          </>
        ) : (
          <div className="case-actions equal">
            <button type="button" disabled={busy !== null} onClick={() => act("feedback", "likely_legitimate", note.trim() || "Agree: left in the log.")}>
              Agree
            </button>
            <button type="button" disabled={busy !== null} onClick={() => act("feedback", "needs_investigation", note.trim() || "Disagree: this deserves a look.")}>
              Disagree
            </button>
            <Info text="Outside the queue: record whether you agree with the run leaving this customer in the log. Without a note of your own, a short one is written for you." />
          </div>
        )}
        <div className="case-actions case-noteonly">
          {!opening && <Reading value={disposition} onChange={setDisposition} />}
          <button type="button" className="quiet" disabled={busy !== null} onClick={() => act("note")}>
            Add a note only
          </button>
        </div>
        <span role="status" className="small">
          {busy ? "Saving..." : ""}
        </span>
      </form>
      {error && <ErrorBox error={error} />}
      <p className="small">Nothing here reaches the order or refund system.</p>
    </>
  );
}

/** The Notes tab's own form: a note with a reading, appended like every other entry. It never moves the case. */
export function NoteForm({ data, runId, onDone }: { data: Case; runId: string; onDone: (kind: string) => void }) {
  const [disposition, setDisposition] = useState<Disposition>("needs_investigation");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = note.trim();
    if (!body) {
      setError(new ApiError(422, { error_code: "note_required", message: "Write the note before adding it.", request_id: "", details: [] }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.appendReview(runId, data.customer.customer_id, { kind: "note", disposition, note: body, idempotency_key: newKey() });
      setNote("");
      onDone("note");
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, null));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="case-noteform" onSubmit={submit}>
      <label>
        Add a note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} rows={2} placeholder="What you looked at and why" />
      </label>
      <div className="filters">
        <Reading value={disposition} onChange={setDisposition} />
        <button type="submit" className="primary" disabled={busy}>
          Add note
        </button>
        <span role="status" className="small">
          {busy ? "Saving..." : ""}
        </span>
      </div>
      {error && <ErrorBox error={error} />}
    </form>
  );
}
