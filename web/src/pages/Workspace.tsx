// The workspace pages outside the case flow: the Audit Log (what reviewers did in this dataset) and the reader's Profile.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Review } from "../api";
import { useSession, useWorkspace } from "../App";
import { Badge, Info, LoadState, PageTitle, Panel, Row, ist, label, number, plural, useLoad, useTypedParam } from "../components/ui";
import { caseId, snapshotDate } from "../derive";
import { ChangePassword } from "./Account";
import "../styles/people.css";

/** An entry by what it did, in the words of the case page's history. A close says how it ended: the lead's reading is the
 *  outcome (confirmed as needs investigation, not confirmed as likely legitimate). The last three are rows of the earlier
 *  two-person workflow. */
export function actionName(review: Pick<Review, "kind" | "disposition">): string {
  switch (review.kind) {
    case "open": return "Review started";
    case "clear": return "Cleared";
    case "escalate": return "Escalated";
    case "close": return review.disposition === "needs_investigation" ? "Closed: confirmed" : review.disposition === "likely_legitimate" ? "Closed: not confirmed" : "Closed: no outcome recorded";
    case "request_approval": return "Escalated (approval requested)";
    case "approve": return "Closed: approved";
    case "reject": return "Closed: rejected";
    case "feedback": return "Feedback";
    default: return "Note";
  }
}
/** Green for a confirmed outcome only; orange for an escalation; cleared, not confirmed and a review started stay grey. */
export const actionTone = (review: Pick<Review, "kind" | "disposition">) =>
  review.kind === "close" && review.disposition === "needs_investigation" ? "green" : review.kind === "escalate" || review.kind === "request_approval" ? "amber" : "gray";

// The endpoint serves workflow events only (opens, clears, escalations, closings; src/arai/service/store.py, run_decisions):
// a note or a feedback is never in it, so there is no chip for notes.
type AuditGroup = "decision" | "open";
const AUDIT_GROUPS: { id: AuditGroup; name: string; kinds: Review["kind"][] }[] = [
  { id: "decision", name: "Decisions", kinds: ["clear", "escalate", "close", "request_approval", "approve", "reject"] },
  { id: "open", name: "Reviews started", kinds: ["open"] },
];
const groupOf = (kind: Review["kind"]): AuditGroup | null => AUDIT_GROUPS.find((group) => group.kinds.includes(kind))?.id ?? null;
/** The reading a reviewer gave with a clear or an escalation. A close carries it in its name; starting a review has none. */
const reading = (review: Review) => (review.kind === "close" || review.kind === "open" || review.disposition === "unresolved" ? "" : label(review.disposition));

const cell = (value: string) => (/[",\r\n]/.test(value) || /^[=+\-@]/.test(value) ? `"${(/^[=+\-@]/.test(value) ? "'" : "") + value.replaceAll('"', '""')}"` : value);
/** The loaded entries as CSV, in the order shown. A value a spreadsheet would run as a formula is written as text. */
export function auditCsv(entries: Review[]): string {
  const rows = entries.map((r) => [r.created_at, r.reviewer_name, actionName(r), caseId(r.customer_id, r.snapshot_cutoff), r.customer_id, reading(r), r.note]);
  return [["when_utc", "who", "action", "case", "customer_id", "reading", "note"], ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function AuditLog() {
  const { run } = useWorkspace();
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const runId = run?.run_id ?? "";
  const [more, setMore] = useState<{ items: Review[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const log = useLoad(() => {
    setMore(null);
    return runId ? api.decisions(runId) : Promise.resolve(null);
  }, [runId]);
  const cursor = more ? more.cursor : log.data?.next_cursor ?? null;
  const loadMore = async () => {
    if (!cursor || !runId) return;
    setLoadingMore(true);
    setFailed(false);
    try {
      const page = await api.decisions(runId, cursor);
      setMore({ items: [...(more?.items ?? []), ...page.items], cursor: page.next_cursor });
    } catch {
      setFailed(true);
    } finally {
      setLoadingMore(false);
    }
  };
  const items = [...(log.data?.items ?? []), ...(more?.items ?? [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()); // newest first
  const count = (id: AuditGroup) => items.filter((r) => groupOf(r.kind) === id).length;
  const groups = AUDIT_GROUPS.filter((group) => count(group.id) > 0); // a chip only for a kind the entries carry
  const chosen = groups.find((group) => group.id === params.get("kind"))?.id ?? null;
  const people = [...new Set(items.map((r) => r.reviewer_name))].sort((a, b) => a.localeCompare(b));
  const who = params.get("who") ?? "";
  const wanted = (params.get("case") ?? "").trim().toLowerCase();
  const shown = items.filter(
    (r) =>
      (!chosen || groupOf(r.kind) === chosen) &&
      (!who || r.reviewer_name === who) &&
      (!wanted || caseId(r.customer_id, r.snapshot_cutoff).toLowerCase().includes(wanted) || r.customer_id.toLowerCase().includes(wanted)),
  );
  /** Kind, person and case are kept in the address, so a filtered log can be sent to someone. */
  const set = (key: "kind" | "who" | "case", value: string) => {
    const to = new URLSearchParams(params);
    if (value) to.set(key, value);
    else to.delete(key);
    setParams(to, { replace: true });
  };
  const caseSearch = useTypedParam(params.get("case") ?? "", (text) => set("case", text));
  const filtered = shown.length !== items.length;
  return (
    <>
      <PageTitle title="Audit log" help="Who started a review, cleared, escalated or closed which case in this dataset. Entries are append-only. Notes are on each case's own page.">
        Case actions in this dataset, newest first.
      </PageTitle>
      {items.length > 0 && (
        <div className="filters audit-filters">
          {groups.length > 1 && (
            <div className="rowline" role="group" aria-label="Filter by kind">
              <button type="button" className="chip" aria-pressed={chosen === null} onClick={() => set("kind", "")}>
                All <span className="tab-count">{number(items.length)}</span>
              </button>
              {groups.map((group) => (
                <button key={group.id} type="button" className="chip" aria-pressed={chosen === group.id} onClick={() => set("kind", group.id)}>
                  {group.name} <span className="tab-count">{number(count(group.id))}</span>
                </button>
              ))}
            </div>
          )}
          <label>
            Person
            <select value={people.includes(who) ? who : ""} onChange={(event) => set("who", event.target.value)}>
              <option value="">Everyone</option>
              {people.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Case or customer id
            <input type="search" {...caseSearch} placeholder="CASE-261008-01037" />
          </label>
          <span className="small muted" role="status">
            {filtered ? `${number(shown.length)} of ${plural(items.length, "loaded entry", "loaded entries")} shown` : `${plural(items.length, "entry", "entries")} loaded`}
            {cursor ? "; older entries are not loaded yet" : ""}
          </span>
          {can("export") && (
            <button type="button" className="export" disabled={shown.length === 0} onClick={() => download(`audit-log-${run ? snapshotDate(run.cutoff).replaceAll(" ", "-") : "entries"}.csv`, auditCsv(shown))}>
              Download CSV
            </button>
          )}
          {can("export") && <Info text="The entries shown now, after the filters, as a CSV file made in this browser. Entries not loaded yet are not in it: load older entries first for the whole log." />}
        </div>
      )}
      <Panel>
        {!runId && <div className="empty">No scored run is selected.</div>}
        {runId && (
          <LoadState state={log} empty={!!log.data && items.length === 0}>
            No review has been started in this dataset yet.
          </LoadState>
        )}
        {items.length > 0 && shown.length === 0 && <div className="empty">No loaded entry matches these filters.</div>}
        {shown.length > 0 && (
          <div className="tablewrap">
            <table className="audit-log">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">
                    Action
                    <Info text="A closed case says how it ended: confirmed or not confirmed by the investigation team. Green marks a confirmed outcome only; cleared and not confirmed are grey; an escalation is orange." />
                  </th>
                  <th scope="col">Case</th>
                  <th scope="col">
                    Reading
                    <Info text="The reading the reviewer gave with a clear or an escalation. A closed case carries its outcome in the action." />
                  </th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.review_id}>
                    <td className="nowrap">{ist(r.created_at)}</td>
                    <td className="nowrap">
                      {r.reviewer_name}
                      {!r.author.verified && <small>unverified name</small>}
                    </td>
                    <td>
                      <Badge text={actionName(r)} tone={actionTone(r)} />
                    </td>
                    <td>
                      <Link className="link mono" to={`/runs/${r.run_id}/customers/${r.customer_id}`}>
                        {caseId(r.customer_id, r.snapshot_cutoff)}
                      </Link>
                      <small>{r.customer_id}</small>
                    </td>
                    <td>{reading(r)}</td>
                    <td className="note">{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {cursor && (
          <p className="more">
            <button type="button" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? "Loading..." : "Load older entries"}
            </button>{" "}
            {failed && <span role="alert">The older entries could not be loaded. Try again.</span>}
          </p>
        )}
      </Panel>
      <p className="small muted">
        Sign-ins, refused requests and exports: {can("administer") ? <Link to="/admin/people">People &amp; access</Link> : "an administrator can read them under People & access"}.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- profile
export function Profile() {
  const { me } = useSession();
  return (
    <div className="profile">
      <PageTitle
        title="Profile"
        help={
          me.auth_mode === "oidc"
            ? "Your name, email, password and groups are managed in your organisation's single sign-on (Keycloak). Change them there; ARAI reads them at each sign-in."
            : me.auth_mode === "password"
              ? "Your account is kept in ARAI. An administrator sets your name and roles and can give you a new password; only you know the one you choose here."
              : "This instance uses the development login: people and their roles come from its configuration, and there is no password to change."
        }
      />
      <div className="grid even stretch">
        <Panel title={me.display_name} aside={<Badge text={me.status} tone={me.status === "active" ? "plain" : "gray"} />}>
          <Row name={me.roles.length === 1 ? "Role" : "Roles"}>
            <span className="chips">
              {me.roles.map((role) => (
                <Badge key={role} text={role} />
              ))}
            </span>
          </Row>
          <Row name="Email">{me.email ?? "not provided by the sign-in"}</Row>
          <Row name="What you can do">
            <span className="chips">
              {me.permissions.map((permission) => (
                <span key={permission} className="chip">
                  {label(permission)}
                </span>
              ))}
            </span>
          </Row>
        </Panel>
        <Panel title="Account information">
          <Row name="Account created">{ist(me.created_at)}</Row>
          <Row name="Last sign-in">{ist(me.last_sign_in_at)}</Row>
          <Row name="This session ends" note={`or after ${me.idle_minutes} minutes without a request`}>
            {ist(me.session_expires_at)}
          </Row>
        </Panel>
      </div>
      {me.auth_mode === "password" && (
        <Panel title="Change password">
          <ChangePassword />
        </Panel>
      )}
    </div>
  );
}
