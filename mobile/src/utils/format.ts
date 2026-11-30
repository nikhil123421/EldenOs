/**
 * Friendly date and time formatting for action cards.
 *
 * Dates from the backend are ISO `YYYY-MM-DD` in Asia/Kolkata. Relative labels
 * ("Today", "Tomorrow") are computed against the current date in Asia/Kolkata
 * so a browser in another timezone still sees the intended day.
 */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function kolkataTodayIso(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
}

function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate()
  )}`;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) {
    return "";
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    return iso;
  }

  const today = kolkataTodayIso();
  if (iso === today) {
    return "Today";
  }
  if (iso === addDaysIso(today, 1)) {
    return "Tomorrow";
  }
  if (iso === addDaysIso(today, -1)) {
    return "Yesterday";
  }

  const date = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${
    MONTHS[date.getUTCMonth()]
  }`;
}

export function formatTime(value: string | undefined): string {
  if (!value) {
    return "";
  }

  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) {
    return value;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (Number.isNaN(hour) || Number.isNaN(minute)) {
    return value;
  }

  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${pad(minute)} ${period}`;
}

export function formatDateTime(
  date: string | undefined,
  time: string | undefined
): string {
  return [formatDate(date), formatTime(time)].filter(Boolean).join(" · ");
}
