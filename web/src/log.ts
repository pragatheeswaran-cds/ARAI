// The UI's log: the browser console, one line per event, with a level and the part of the app that wrote it.
//
// What is written: what was asked of the API (method, path, status, error code, request id, duration), sign-in and
// sign-out, and errors nothing else caught. What is never written: a request or response body (passwords, notes), the
// CSRF token, or a query string (it can carry a search text). The request id is the one the server's log carries, so a
// line here leads to the line there.
//
// Level: warnings and errors in a built UI, everything under `npm run dev`, nothing under the tests. To see more on a
// running instance, set it in the console and reload:  localStorage.setItem("arai.logLevel", "debug")

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
const ORDER: LogLevel[] = ["debug", "info", "warn", "error", "silent"];
export const LEVEL_KEY = "arai.logLevel";

function defaultLevel(): LogLevel {
  if (import.meta.env.MODE === "test") return "silent";
  return import.meta.env.DEV ? "debug" : "warn";
}

function storedLevel(): LogLevel | null {
  try {
    const stored = window.localStorage.getItem(LEVEL_KEY);
    return stored && (ORDER as string[]).includes(stored) ? (stored as LogLevel) : null;
  } catch {
    return null; // nothing can be read: the default level
  }
}

let level: LogLevel = storedLevel() ?? defaultLevel();
export const logLevel = () => level;
/** For this page only; `localStorage.setItem("arai.logLevel", ...)` keeps it across reloads. */
export const setLogLevel = (next: LogLevel) => {
  level = next;
};

type Fields = Record<string, string | number | boolean | null | undefined>;

function write(at: Exclude<LogLevel, "silent">, scope: string, message: string, fields?: Fields, error?: unknown): void {
  if (ORDER.indexOf(at) < ORDER.indexOf(level)) return;
  const shown = Object.entries(fields ?? {})
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  const line = `${new Date().toISOString()} ${at.toUpperCase()} arai.${scope} ${message}${shown ? " " + shown : ""}`;
  if (error === undefined) console[at](line);
  else console[at](line, error);
}

export type Logger = {
  debug: (message: string, fields?: Fields) => void;
  info: (message: string, fields?: Fields) => void;
  warn: (message: string, fields?: Fields, error?: unknown) => void;
  error: (message: string, fields?: Fields, error?: unknown) => void;
};

/** A logger for one part of the app: `logger("api").warn("request failed", { status: 500 })`. */
export function logger(scope: string): Logger {
  return {
    debug: (message, fields) => write("debug", scope, message, fields),
    info: (message, fields) => write("info", scope, message, fields),
    warn: (message, fields, error) => write("warn", scope, message, fields, error),
    error: (message, fields, error) => write("error", scope, message, fields, error),
  };
}

/** Errors nothing caught: a script error and a promise rejected with nobody listening. Call once, at start. */
export function logUncaughtErrors(target: Window = window): void {
  const log = logger("app");
  target.addEventListener("error", (event) => {
    // a resource that failed to load (an image, a script) arrives here without a message
    if (event.error === undefined && !event.message) return;
    log.error("uncaught error", { source: event.filename ? `${event.filename.split("/").pop()}:${event.lineno}` : undefined }, event.error ?? event.message);
  });
  target.addEventListener("unhandledrejection", (event) => {
    log.error("unhandled promise rejection", undefined, event.reason);
  });
}
