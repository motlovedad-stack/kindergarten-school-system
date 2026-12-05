/**
 * Minimal structured logger. Log action names, IDs and error codes only:
 * never names, phone numbers, e-mails, coordinates, passwords or tokens.
 */
type Level = "debug" | "info" | "warn" | "error";

function emit(level: Level, event: string, data?: Record<string, unknown>) {
  if (level === "debug" && process.env.NODE_ENV === "production") return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (e: string, d?: Record<string, unknown>) => emit("debug", e, d),
  info: (e: string, d?: Record<string, unknown>) => emit("info", e, d),
  warn: (e: string, d?: Record<string, unknown>) => emit("warn", e, d),
  error: (e: string, d?: Record<string, unknown>) => emit("error", e, d),
};

export function errorInfo(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return { error: err.name, message: err.message.slice(0, 200), ...(code ? { code } : {}) };
  }
  return { error: String(err).slice(0, 200) };
}
