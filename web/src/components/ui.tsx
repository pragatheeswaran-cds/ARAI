import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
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

/** A count with its noun in the right number: "1 case", "3 cases". `many` is for a plural that is not the singular plus "s". */
export function plural(n: number, one: string, many?: string): string {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many ?? one + "s"}`;
}

export const shortId =(id: string, keep = 10) => (id.length > keep + 4 ? id.slice(0, keep) + "..." : id);

// ---------------------------------------------------------------- data loading
export type Loaded<T> = { data: T | null; error: ApiError | null; loading: boolean; reload: () => void };

/** Runs an async loader when its dependencies change. A stale response never overwrites a newer one. */
/** A text box whose value lives in the address. The box keeps what was typed itself and writes it to the address on
 *  every change: bound straight to the address, it loses letters, because the address changes a moment after the key.
 *  A value that arrives from elsewhere (a link, Back, "Clear filters") is taken while the box is not being typed in. */
export function useTypedParam(value: string, write: (text: string) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(value);
  }, [value]);
  return {
    ref,
    value: text,
    onChange: (event: { target: { value: string } }) => {
      setText(event.target.value);
      write(event.target.value);
    },
  };
}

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
    <span className="detail-wrap">
      <label className="detail-toggle">
        <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> Model detail
      </label>
      <Info text="Show how the model reached the score: run and bundle identifiers, the score breakdown, the threshold slider and the return-rate rule's rank" />
    </span>
  );
}

// ---------------------------------------------------------------- building blocks
/** An "i" beside a title, a figure or a row: what would otherwise be a sentence on the page. The text shows on hover,
 *  on keyboard focus and on a tap; with "Help: " before it, it is the button's accessible name, so a screen reader reads
 *  it in place. The bubble is placed against the viewport, so a card that clips its content does not clip it. */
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
        aria-label={"Help: " + text}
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
      document.title = "ARAI - return review";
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

/** A section of a page that is closed until asked for: secondary detail kept off the first view. The title is the
 *  button (a native details/summary, so it works by keyboard and is announced as collapsed or expanded). `open` is how
 *  it starts; the reader's own opening and closing is kept after that. `note` is a short line at the right of the title. */
export function Fold({ title, children, help, note, open = false }: { title: string; children: ReactNode; help?: string; note?: ReactNode; open?: boolean }) {
  const [isOpen, setIsOpen] = useState(open);
  useEffect(() => setIsOpen(open), [open]);
  return (
    <details className="fold" open={isOpen}>
      <summary
        onClick={(event) => {
          event.preventDefault(); // the state is kept here, so the content is only built once it is asked for
          if (!(event.target as HTMLElement).closest("button")) setIsOpen((value) => !value); // the "i" is not the title
        }}
      >
        <h2 style={{ margin: 0, font: "inherit" }}>{title}</h2>
        {help && <Info text={help} />}
        {note && <span className="fold-note">{note}</span>}
      </summary>
      {isOpen && <div className="fold-body">{children}</div>}
    </details>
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
    run_output_missing: "The results of this run are no longer available. Retry it on the Datasets page, under View results.",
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

// ---------------------------------------------------------------- revamp (17 Dec 2026): figures drawn, not described
export type Tone = "ink" | "accent" | "flag" | "ok" | "quiet";
const toneClass = (tone: Tone) => (tone === "ink" ? "" : " " + tone);

/** A share from 0 to 1 as a bar. `mark` (0 to 1) is a reference line: the expected rate, similar styles, a baseline.
 *  The bar is decoration: always write the number beside it, so nothing is read from the bar alone. */
export function Meter({ value, mark, tone = "ink", inline = false, width }: { value: number | null | undefined; mark?: number | null; tone?: Tone; inline?: boolean; width?: number }) {
  const share = (v: number) => Math.max(0, Math.min(1, v)) * 100;
  return (
    <span className={"meter" + (inline ? " inline" : "")} style={width ? { width } : undefined} aria-hidden="true">
      {value !== null && value !== undefined && <span className={"meter-fill" + toneClass(tone)} style={{ width: `${share(value)}%` }} />}
      {mark !== null && mark !== undefined && <span className="meter-mark" style={{ left: `${share(mark)}%` }} />}
    </span>
  );
}

/** A labelled meter row: the name and its number above the bar. `markLabel` says what the bar's reference line stands
 *  for and where it is ("expected 19%"): the bar is hidden from a screen reader, so this is how it hears the reference. */
export function MeterRow({ name, value, share, mark, tone, help, markLabel }: { name: ReactNode; value: ReactNode; share: number | null | undefined; mark?: number | null; tone?: Tone; help?: string; markLabel?: string }) {
  return (
    <div>
      <div className="pair">
        <strong>
          {name}
          {help && <Info text={help} />}
        </strong>
        <span className="num">
          {value}
          {markLabel && <span className="sr-only"> ({markLabel})</span>}
        </span>
      </div>
      <Meter value={share} mark={mark} tone={tone} />
    </div>
  );
}

export type Part = { name: string; value: number; color: string };
/** One bar cut into parts of a whole, with a legend that carries every number. */
export function Split({ parts, format, label }: { parts: Part[]; format: (value: number) => string; label: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <div>
      <div className="split" role="img" aria-label={label}>
        {total > 0 && parts.map((part) => <span key={part.name} style={{ width: `${(part.value / total) * 100}%`, background: part.color }} />)}
      </div>
      <div className="rowline small" style={{ gap: "4px 14px", marginTop: 8 }}>
        {parts.map((part) => (
          <span key={part.name}>
            <i className="swatch" style={{ background: part.color }} />
            {part.name} <strong className="num">{format(part.value)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

/** A headline figure in its own card. With `to` it is a link to where the figure is explained (a react-router path is
 *  given), with `onClick` a button; otherwise a plain card. A plain card shows `help` behind an "i". A link or a button
 *  cannot hold another button, so there `help` is read out with the tile: after `label` in its accessible name, or as
 *  hidden text after what the tile shows when no `label` is given. In a `.tiles` row the tiles share three rows (name,
 *  value, and a foot that holds `children` and the note), so values stand on one line across the row. */
export function Tile({ name, value, note, help, children, onClick, pressed, label, to }: { name: string; value: ReactNode; note?: ReactNode; help?: string; children?: ReactNode; onClick?: () => void; pressed?: boolean; label?: string; to?: string }) {
  const acts = !!onClick || !!to;
  const spoken = label && help ? label + (/[.!?]$/.test(label) ? " " : ". ") + help : label;
  const body = (
    <>
      <span className="tile-name">
        {name}
        {help && !acts && <Info text={help} />}
      </span>
      <span className="tile-value">{value}</span>
      {(children || note) && (
        <span className="tile-foot">
          {children}
          {note && <span className="tile-note">{note}</span>}
        </span>
      )}
      {help && acts && !label && <span className="sr-only">{help}</span>}
    </>
  );
  if (to) {
    return (
      <Link className="tile tile-card" to={to} aria-label={spoken}>
        {body}
      </Link>
    );
  }
  return onClick ? (
    <button type="button" className="tile tile-card" onClick={onClick} aria-pressed={pressed} aria-label={spoken}>
      {body}
    </button>
  ) : (
    <div className="tile tile-card">{body}</div>
  );
}

/** Where something stands in a fixed sequence (the states of a case). `label` says it in words. `tone` colours the
 *  current step by what it means: "ok" for closed, "flag" for escalated; without it the step is the action blue. */
export function Steps({ steps, current, label, tone }: { steps: string[]; current: number; label: string; tone?: "ok" | "flag" }) {
  return (
    <div className={"steps" + (tone === "ok" ? " closed" : tone === "flag" ? " escalated" : "")} role="img" aria-label={label}>
      {steps.map((step, index) => (
        <span key={step} className={index === current ? "now" : index < current ? "done" : undefined}>
          {step}
        </span>
      ))}
    </div>
  );
}

export type TabItem<T extends string> = { id: T; label: string; count?: number | string | null };
/** Tabs across a page or a panel. The page keeps which one is chosen (usually in the address). Only the chosen tab is a
 *  Tab stop; Left, Right, Home and End move between tabs and choose the one that gets focus. `controls` is the id of the
 *  element the tabs switch (give it role="tabpanel"). */
export function TabBar<T extends string>({ tabs, current, onChange, label, controls }: { tabs: TabItem<T>[]; current: T; onChange: (id: T) => void; label: string; controls?: string }) {
  const list = useRef<HTMLDivElement>(null);
  const known = tabs.some((tab) => tab.id === current); // an unknown choice must not leave the tabs out of the Tab order
  const keys = (event: ReactKeyboardEvent) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
    if (!tabs.length) return;
    const here = Math.max(0, tabs.findIndex((tab) => tab.id === current));
    const to = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (here + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    event.preventDefault();
    onChange(tabs[to].id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={list} onKeyDown={keys}>
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === current}
          aria-controls={controls}
          tabIndex={tab.id === current || (!known && index === 0) ? 0 : -1}
          className={tab.id === current ? "active" : undefined}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count !== null && tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
