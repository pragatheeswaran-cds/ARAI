// The Linked accounts tab: the group drawn as a graph (a node opens that account's case) and a table of what the
// accounts share. Sharing identifiers is evidence about a relationship, not about a person: households share too.
import { Link } from "react-router-dom";
import type { Case, Community } from "../../api";
import { useWorkspace } from "../../App";
import { Badge, Info, Meter, MeterRow, Panel, Row, number, percent } from "../../components/ui";
import { signalOf } from "./lines";

type IdType = Community["edges"][number]["types"][number];
const TYPES: IdType[] = ["address", "device", "payment", "phone", "email"];
const TYPE_LABEL: Record<IdType, string> = { address: "Address", device: "Device", payment: "Payment", phone: "Phone", email: "Email" };
/** A group's kind in the words the screens use; the API's values (ring, household) are unchanged. */
export const kindLabel = (kind: "ring" | "household") => (kind === "ring" ? "coordinated group" : "household");
/** The customer's own number, the part that tells two accounts of one dataset apart. */
const short = (customerId: string) => customerId.split("-").pop() ?? customerId;

function Graph({ community, self, runId }: { community: Community; self: string; runId: string }) {
  const members = community.members;
  const n = members.length;
  const size = Math.max(300, Math.min(560, n * 34)); // room for every node on the circle
  const radius = size / 2 - 38;
  const at = new Map(
    members.map((m, index) => {
      const angle = (index / n) * 2 * Math.PI - Math.PI / 2;
      return [m.customer_id, { x: size / 2 + (n === 1 ? 0 : radius * Math.cos(angle)), y: size / 2 + (n === 1 ? 0 : radius * Math.sin(angle)) }];
    }),
  );
  return (
    <div className="tablewrap">
      <div className="case-graph" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
          {community.edges.map((e) => {
            const a = at.get(e.a);
            const b = at.get(e.b);
            if (!a || !b) return null;
            const matched = e.coordinated_claim_matches > 0;
            return (
              <g key={e.a + e.b}>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={matched ? "var(--flag)" : "var(--muted)"} strokeWidth={matched ? 5 : 1.5} />
                {matched && (
                  <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--flag)" stroke="var(--surface)" strokeWidth="3" paintOrder="stroke">
                    {e.coordinated_claim_matches}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {members.map((m) => {
          const p = at.get(m.customer_id)!;
          const style = { left: p.x - 26, top: p.y - 26 };
          const words = `${m.customer_id}, ${m.risk_score === null ? "not ranked" : `score ${m.risk_score.toFixed(1)}`}, ${m.selected_for_review ? "in the review queue" : "not in the queue"}`;
          const className = "case-node" + (m.selected_for_review ? " in" : "") + (m.customer_id === self ? " me" : "");
          return m.customer_id === self ? (
            <span key={m.customer_id} className={className} style={style} title={`This customer: ${words}`} aria-label={`This customer: ${words}`} role="img">
              {short(m.customer_id)}
            </span>
          ) : (
            <Link key={m.customer_id} className={className} style={style} to={`/runs/${runId}/customers/${m.customer_id}`} title={words} aria-label={`Open ${words}`}>
              {short(m.customer_id)}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function GroupPanel({ community, self, runId }: { community: Community; self: string; runId: string }) {
  const { run } = useWorkspace();
  const rate = community.purchased_units ? community.requested_units / community.purchased_units : null;
  const mean = run?.mean_return_rate ?? null;
  return (
    <Panel
      title="The group"
      help={`${community.size} accounts linked by two or more shared identifier types. ${
        community.kind === "ring"
          ? "Coordinated group: a stated rule over observed evidence, met by claims on the same style within 7 days or by two or more members in the review queue."
          : "Household: no matched claim, and at most one member in the review queue."
      } Method: ${community.method === "louvain" ? "one part of a large component, split by Louvain" : "a whole connected component"}. Membership is evidence about a relationship; a household shares identifiers too.`}
      aside={
        <span className="rowline">
          <Badge text={kindLabel(community.kind)} tone={community.kind === "ring" ? "amber" : "gray"} />
          <Link to={`/runs/${runId}/customers?view=groups&community_id=${encodeURIComponent(community.id)}`}>See the group in Cases</Link>
        </span>
      }
    >
      <Graph community={community} self={self} runId={runId} />
      <div className="rowline small case-graph-key">
        <span>
          <span className="dot on case-in-key" /> in the review queue
        </span>
        <span>
          <span className="dot" /> not in the queue
        </span>
        <span>
          <span className="dot case-me-key" /> this customer
        </span>
        <span>
          <i className="case-edge-key" /> thick line: claims matched on one style within 7 days, with their number
        </span>
      </div>
      <div className="stack case-after">
        <MeterRow
          name="Accounts in the review queue"
          value={`${number(community.selected_count)} of ${number(community.size)}`}
          share={community.size ? community.selected_count / community.size : null}
          tone="flag"
        />
        <MeterRow
          name="Group return rate"
          help="Units requested for return over units bought on mature sale lines, across the group. The line is the mean across the ranked customers of this dataset."
          value={`${percent(rate, 0)}${mean !== null ? ` / all customers ${percent(mean, 0)}` : ""}`}
          share={rate}
          mark={mean}
          markLabel={mean !== null ? "line: all customers" : undefined}
          tone="accent"
        />
        <Row name="Matched claims" help="Claims by two members on the same style within 7 days.">
          {number(community.coordinated_claim_matches)}
        </Row>
      </div>
    </Panel>
  );
}

type ShareRow = {
  customer_id: string;
  self: boolean;
  types: Set<IdType>;
  score: number | null;
  rank: number | null;
  selected: boolean;
  rate: number | null;
  units: string | null;
  neighbor: Case["neighbors"][number] | null;
};

function ShareTable({ data, runId }: { data: Case; runId: string }) {
  const self = data.customer.customer_id;
  const group = data.community;
  const neighborOf = new Map(data.neighbors.map((n) => [n.customer_id, n]));
  const rows: ShareRow[] = (group?.members ?? []).map((m) => ({
    customer_id: m.customer_id,
    self: m.customer_id === self,
    types: new Set((group?.edges ?? []).filter((e) => e.a === m.customer_id || e.b === m.customer_id).flatMap((e) => e.types)),
    score: m.risk_score,
    rank: m.rank,
    selected: m.selected_for_review,
    rate: m.mature_purchased_units ? m.mature_requested_units / m.mature_purchased_units : null,
    units: `${m.mature_requested_units} / ${m.mature_purchased_units}`,
    neighbor: neighborOf.get(m.customer_id) ?? null,
  }));
  // an account that shares with this customer but is not a member of the group still belongs in the table
  for (const n of data.neighbors) {
    if (rows.some((row) => row.customer_id === n.customer_id)) continue;
    rows.push({ customer_id: n.customer_id, self: false, types: new Set(n.shared_types), score: n.risk_score, rank: n.rank, selected: n.selected_for_review, rate: null, units: null, neighbor: n });
  }
  const count = signalOf(data, "supported_neighbor_count");
  const fanout = signalOf(data, "max_identifier_fanout");
  const used = TYPES.filter((type) => rows.some((row) => row.types.has(type)));
  return (
    <Panel
      title="What the accounts share"
      help="A link needs at least two shared identifier types (address, device, payment). A value used by more than 25 accounts is ignored. A filled dot: the account shares that identifier with another account listed here. Sharing is evidence about a relationship: households share too. These counts are not inputs to the model."
    >
      {rows.length === 0 ? (
        <p className="muted">No account shares two identifier types with this customer.</p>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Account</th>
                {used.map((type) => (
                  <th scope="col" key={type}>
                    {TYPE_LABEL[type]} <span className="num">({rows.filter((row) => row.types.has(type)).length})</span>
                  </th>
                ))}
                <th scope="col">
                  Score / rank
                  <Info text="The account's own score and rank in this dataset. It says nothing about the customer whose case is shown." />
                </th>
                <th scope="col">
                  Return rate
                  <Info text="Units requested for return over units bought on mature sale lines." />
                </th>
                <th scope="col">
                  Shares with this customer
                  <Info text="Identifier types this account shares with the customer whose case is shown." />
                </th>
                <th scope="col">
                  Largest group on one value
                  <Info text="The largest number of accounts using one of the shared values." />
                </th>
                <th scope="col">
                  Matched claims
                  <Info text="This customer's claims that the account matched on the same style within 7 days." />
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.customer_id} className={row.self ? "current" : undefined}>
                  <th scope="row">
                    {row.self ? (
                      <span className="mono">{row.customer_id}</span>
                    ) : (
                      <Link className="link mono" to={`/runs/${runId}/customers/${row.customer_id}`}>
                        {row.customer_id}
                      </Link>
                    )}
                    <small>{row.self ? "this customer" : row.selected ? "in the review queue" : "not in the queue"}</small>
                  </th>
                  {used.map((type) => (
                    <td key={type}>
                      <span className={"dot" + (row.types.has(type) ? " on" : "")} role="img" aria-label={row.types.has(type) ? "shared" : "not shared"} />
                    </td>
                  ))}
                  <td className="num">
                    {row.score === null ? "not ranked" : row.score.toFixed(1)}
                    <small>{row.rank ? `rank ${number(row.rank)}` : ""}</small>
                  </td>
                  <td className="nowrap num">
                    {row.rate === null ? (
                      <span className="muted">n/a</span>
                    ) : (
                      <>
                        <Meter inline value={row.rate} tone={row.self ? "accent" : "ink"} />
                        {percent(row.rate, 0)}
                        <small>{row.units} units</small>
                      </>
                    )}
                  </td>
                  <td>{row.self ? "" : row.neighbor ? row.neighbor.shared_types.join(" + ") : <span className="muted">none directly</span>}</td>
                  <td className="num">{row.neighbor ? `${number(row.neighbor.max_value_fanout)} ${row.neighbor.max_value_fanout === 1 ? "account" : "accounts"}` : ""}</td>
                  <td className="num">{row.neighbor ? (row.neighbor.coordinated_claim_matches ? number(row.neighbor.coordinated_claim_matches) : "none") : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {count && <Row name={count.label}>{count.value ?? 0}</Row>}
      {fanout && <Row name={fanout.label}>{fanout.value ?? 0}</Row>}
    </Panel>
  );
}

export function LinkedTab({ data, runId }: { data: Case; runId: string }) {
  return (
    <>
      {data.community && <GroupPanel community={data.community} self={data.customer.customer_id} runId={runId} />}
      <ShareTable data={data} runId={runId} />
    </>
  );
}
