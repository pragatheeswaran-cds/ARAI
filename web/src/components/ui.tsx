import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api";

// ---------------------------------------------------------------- formatting
export const label = (text: string) => text.replaceAll("_", " ");

export function percent(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? "n/a" : (value * 100).toFixed(digits) + "%";
}

export function number(value: number | null | undefined, digits = 0): string {
  return value === null || value === undefined ? "n/a" : value.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function rupees(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : "INR " + value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

/** Timestamps are stored in UTC and shown in India Standard Time. */
export function ist(value: string | null | undefined, withTime = true): string {
  if (!value) return "n/a";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const options: Intl.DateTimeFormatOptions = { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" };
  if (withTime) Object.assign(options, { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.toLocaleString("en-GB", options) + (withTime ? " IST" : "");
}

export const shortId = (id: string, keep = 10) => (id.length > keep + 4 ? id.slice(0, keep) + "..." : id);

// ---------------------------------------------------------------- data loading
export type Loaded<T> = { data: T | null; error: ApiError | null; loading: boolean; reload: () => void };

/** Runs an async loader when its dependencies change. A stale response never overwrites a newer one. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const latest = useRef(0);
  const lastTick = useRef(0);
  useEffect(() => {
    const call = ++latest.current;
    const refresh = lastTick.current !== tick; // reload() keeps what is shown; a new question clears it
    lastTick.current = tick;
    setState((previous) => ({ data: refresh ? previous.data : null, loading: true, error: null }));
    loader().then(
      (data) => call === latest.current && setState({ data, error: null, loading: false }),
      (error) =>
        call === latest.current &&
        setState({ data: null, loading: false, error: error instanceof ApiError ? error : new ApiError(0, null) }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  return { ...state, reload };
}

// ---------------------------------------------------------------- analyst view and model detail (AM-80)
const DETAIL_KEY = "arai.modelDetail";
const DETAIL_EVENT = "arai-model-detail";
let detailNow: boolean | null = null; // the choice made on this page; where nothing can be stored it lasts until the page is left
function storedDetail(): boolean {
  if (detailNow !== null) return detailNow;
  try {
    return window.localStorage.getItem(DETAIL_KEY) === "1";
  } catch {
    return false; // a private window: the analyst view, which needs nothing stored
  }
}
/** Whether the screens show the model's internals (run and bundle identifiers, the score breakdown table, the threshold
 *  slider, the return-rate rule's rank). Off by default: the analyst view. One choice for every screen, kept in this browser. */
export function useModelDetail(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(storedDetail);
  useEffect(() => {
    const sync = () => setOn(storedDetail());
    window.addEventListener(DETAIL_EVENT, sync);
    return () => window.removeEventListener(DETAIL_EVENT, sync);
  }, []);
  const set = useCallback((next: boolean) => {
    detailNow = next;
    try {
      window.localStorage.setItem(DETAIL_KEY, next ? "1" : "0");
    } catch {
      /* not stored: the choice lasts until the page is left */
    }
    setOn(next);
    window.dispatchEvent(new Event(DETAIL_EVENT));
  }, []);
  return [on, set];
}

export function ModelDetailToggle() {
  const [on, set] = useModelDetail();
  return (
    <label className="detail-toggle" title="Show how the model reached the score: run and bundle identifiers, the score breakdown, the threshold slider and the return-rate rule's rank">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> Model detail
    </label>
  );
}

// ---------------------------------------------------------------- building blocks
/** An "i" beside a title, a figure or a row: what would otherwise be a sentence on the page. The text shows on hover,
 *  on keyboard focus and on a tap; it is the button's accessible name, so a screen reader reads it in place. The bubble is
 *  placed against the viewport, so a card that clips its content does not clip it. */
export function Info({ text }: { text: string }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (box) setAt({ left: Math.max(8, Math.min(box.left - 8, window.innerWidth - 352)), top: box.bottom + 6 });
  };
  const hide = () => setAt(null);
  useEffect(() => {
    if (!at) return;
    window.addEventListener("scroll", hide, true); // the bubble is fixed: it would stay behind as the page moves
    return () => window.removeEventListener("scroll", hide, true);
  }, [at]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="info"
        aria-label={text}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={show}
        onKeyDown={(event) => event.key === "Escape" && hide()}
      >
        i
      </button>
      {at && (
        <span className="info-tip" style={at} aria-hidden="true">
          {text}
        </span>
      )}
    </>
  );
}

/** The head of a page: where it sits (`crumbs`, on a page reached from a list), its name, a sentence about it, and
 *  what can be done with the whole page (`actions`, at the right). */
export function PageTitle({ title, children, crumbs, actions, help }: { title: string; children?: ReactNode; crumbs?: ReactNode; actions?: ReactNode; help?: string }) {
  useEffect(() => {
    document.title = `${title} - ARAI`; // each screen names itself in the tab and in a screen reader's page list
    return () => {
      document.title = "ARAI - return abuse investigation";
    };
  }, [title]);
  return (
    <div className="heading">
      <div>
        {crumbs && (
          <nav className="crumbs small" aria-label="Breadcrumb">
            {crumbs}
          </nav>
        )}
        <div className="titled">
          <h1>{title}</h1>
          {help && <Info text={help} />}
        </div>
        {children && <p className="muted">{children}</p>}
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </div>
  );
}

export type Kpi = { name: string; value: ReactNode; note?: ReactNode; help?: string };
/** A strip of headline figures in one card, at the top of a page or a tab. `caption` names the strip for a screen reader. */
export function Kpis({ caption, items }: { caption: string; items: Kpi[] }) {
  return (
    <section className="kpis" aria-label={caption}>
      {items.map((item) => (
        <div className="kpi" key={item.name}>
          <div className="kpi-name">
            {item.name}
            {item.help && <Info text={item.help} />}
          </div>
          <div className="kpi-value">{item.value}</div>
          {item.note && <small>{item.note}</small>}
        </div>
      ))}
    </section>
  );
}

export function Stat({ name, value, note, help }: { name: string; value: ReactNode; note?: ReactNode; help?: string }) {
  return (
    <div className="stat">
      <div className="small">
        {name}
        {help && <Info text={help} />}
      </div>
      <div className="value">{value}</div>
      {note && <small className="muted">{note}</small>}
    </div>
  );
}

export function Badge({ text, tone = "plain", className = "", title }: { text: string; tone?: "plain" | "amber" | "gray" | "green"; className?: string; title?: string }) {
  return (
    <span className={"badge " + tone + (className ? " " + className : "")} title={title}>
      {label(text)}
    </span>
  );
}

/** A short identifier shown in full, copied to the clipboard on click (decision D4: no hashing, no truncation). */
export function CopyId({ id, showId = true }: { id: string; showId?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <>
      {showId && <span className="id">{id}</span>}
      <button
        type="button"
        className="copy"
        aria-label={`Copy ${id}`}
        title="Copy to clipboard"
        onClick={() => {
          navigator.clipboard?.writeText(id).then(() => setDone(true), () => setDone(false));
          setTimeout(() => setDone(false), 1200);
        }}
      >
        {done ? "copied" : "copy"}
      </button>
    </>
  );
}

export function Panel({ title, children, aside, help }: { title?: string; children: ReactNode; aside?: ReactNode; help?: string }) {
  return (
    <section className="panel">
      {(title || aside) && (
        <div className="panel-head">
          {title && (
            <div className="titled">
              <h2>{title}</h2>
              {help && <Info text={help} />}
            </div>
          )}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Callout({ children }: { children: ReactNode }) {
  return <div className="callout">{children}</div>;
}

export function Row({ name, note, children, help }: { name: ReactNode; note?: ReactNode; children: ReactNode; help?: string }) {
  return (
    <div className="signal">
      <span>
        {name}
        {help && <Info text={help} />}
        {note && <small>{note}</small>}
      </span>
      <strong>{children}</strong>
    </div>
  );
}

/** Loading, failed and empty are different states and say so. */
export function LoadState({ state, empty, children }: { state: Loaded<unknown>; empty?: boolean; children?: ReactNode }) {
  if (state.loading && state.data === null) {
    return (
      <div className="empty" role="status">
        Loading...
      </div>
    );
  }
  if (state.error) return <ErrorBox error={state.error} retry={state.reload} />;
  if (empty) return <div className="empty">{children ?? "Nothing to show."}</div>;
  return null;
}

export function ErrorBox({ error, retry }: { error: ApiError; retry?: () => void }) {
  const meaning: Record<string, string> = {
    run_not_ready: "This run has not finished, so it has no results yet.",
    run_output_missing: "The results of this run are no longer available. Submit a retry from Datasets and runs.",
    not_found: "This item does not exist in the selected run.",
    network: "The API could not be reached. Check that the service is running.",
  };
  return (
    <div className="error" role="alert">
      <strong>{meaning[error.code] ?? error.message}</strong>
      <div className="small">
        Error code {error.code}
        {error.body?.request_id ? ` / request ${error.body.request_id}` : ""}
      </div>
      {error.body?.details?.length ? (
        <ul>
          {error.body.details.slice(0, 12).map((d, i) => (
            <li key={i}>
              {d.rule_id}
              {d.table ? ` / ${d.table}` : ""}
              {d.row_key ? ` / ${d.row_key}` : ""} ({d.count})
            </li>
          ))}
        </ul>
      ) : null}
      {retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
