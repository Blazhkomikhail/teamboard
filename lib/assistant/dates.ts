import { z } from "zod";

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

// Deliberately forgiving: small models often omit `kind` or write
// "next friday" in `weekday`. We accept any of these shapes and normalize
// them on the server in `resolveDue`, instead of failing the whole tool call.
export const dueSchema = z
  .object({
    kind: z.string().optional(),
    date: z
      .string()
      .optional()
      .describe("YYYY-MM-DD, only if the user typed an exact date"),
    days: z
      .number()
      .optional()
      .describe("days from today, 0 means today, 1 means tomorrow"),
    weekday: z.string().optional().describe("monday, tuesday, ... sunday"),
    week: z
      .string()
      .optional()
      .describe("next, only when the user says 'next <weekday>'"),
  })
  .nullable()
  .optional();

export type DueInput = z.infer<typeof dueSchema>;

type StrictDue =
  | { kind: "date"; date: string }
  | { kind: "days_from_today"; days: number }
  | { kind: "weekday"; weekday: Weekday; week: "this" | "next" };

export type ResolvedDue = {
  // undefined = leave unchanged, null = clear, string = YYYY-MM-DD
  value?: string | null;
  error?: string;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Today's calendar date (YYYY-MM-DD) in the given time zone.
function todayIn(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// Calendar arithmetic on a date string. Uses 12:00 UTC so DST can never
// shift the result to a neighbouring day.
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Monday = 0 ... Sunday = 6
function weekdayIndex(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // Sunday = 0
  return (day + 6) % 7;
}

function normalizeDue(due: NonNullable<DueInput>): StrictDue | { error: string } {
  if (due.date) {
    const date = due.date.trim();
    if (!isRealIsoDate(date)) {
      return { error: "Invalid date. Use the format YYYY-MM-DD." };
    }
    return { kind: "date", date };
  }

  if (typeof due.days === "number") {
    if (!Number.isInteger(due.days) || due.days < 0 || due.days > 365) {
      return { error: "days must be a whole number from 0 to 365." };
    }
    return { kind: "days_from_today", days: due.days };
  }

  if (due.weekday) {
    const raw = due.weekday.trim().toLowerCase();
    const isNext = raw.startsWith("next ") || due.week?.trim().toLowerCase() === "next";
    const name = raw.replace(/^(next|this)\s+/, "");
    const weekday = WEEKDAYS.find((w) => w === name);
    if (weekday) {
      return { kind: "weekday", weekday, week: isNext ? "next" : "this" };
    }
  }

  return {
    error:
      "Invalid due. Provide date (YYYY-MM-DD), days (0 to 365), or weekday (monday to sunday).",
  };
}

export function resolveDue(
  due: DueInput,
  now: Date,
  timeZone: string,
): ResolvedDue {
  if (due === undefined) return {};
  if (due === null) return { value: null };

  const normalized = normalizeDue(due);
  if ("error" in normalized) return { error: normalized.error };

  const today = todayIn(now, timeZone);

  switch (normalized.kind) {
    case "date":
      return { value: normalized.date };

    case "days_from_today":
      return { value: addDays(today, normalized.days) };

    case "weekday": {
      const todayIndex = weekdayIndex(today);
      const targetIndex = WEEKDAYS.indexOf(normalized.weekday);

      if (normalized.week === "next") {
        // Same weekday in the next Monday-Sunday week.
        return { value: addDays(today, 7 - todayIndex + targetIndex) };
      }

      // Nearest such weekday strictly after today.
      const diff = (targetIndex - todayIndex + 7) % 7 || 7;
      return { value: addDays(today, diff) };
    }
  }
}