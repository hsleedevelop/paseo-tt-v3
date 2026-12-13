// View rules copied from hs-apps apps/tt-v3/site/model.js so this dashboard sorts and flags cards
// exactly like the TT v3 screen. Change both together. All dates are KST calendar days.
import type { Card } from "./dashboard";

export type Lane = "home" | "company";
export type KstNow = { date: string; time: string };

export const LANES: { id: Lane; label: string }[] = [
  { id: "home", label: "홈프" },
  { id: "company", label: "회프" },
];
const RANK = { high: 0, medium: 1, low: 2 } as const;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function kstNow(at = new Date()): KstNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Past due: with a time, once that minute passes; date only, once that day is over. Done cards never are. */
export function isOverdue(card: Card, now: KstNow) {
  if (card.status === "done" || !card.due_date) return false;
  if (card.due_date !== now.date) return card.due_date < now.date;
  return Boolean(card.due_time) && card.due_time! < now.time;
}

/** Doing first, then by due date (undated last), then High > Medium > Low on the same day, then time, then oldest. */
export function compareOpen(a: Card, b: Card) {
  const doing = Number(b.status === "doing") - Number(a.status === "doing");
  if (doing) return doing;
  const date = (c: Card) => c.due_date || "~";
  const time = (c: Card) => c.due_time || "99:99";
  if (date(a) !== date(b)) return date(a) < date(b) ? -1 : 1;
  if (a.priority !== b.priority) return RANK[a.priority] - RANK[b.priority];
  if (time(a) !== time(b)) return time(a) < time(b) ? -1 : 1;
  return a.id - b.id;
}

/** 오늘 / 내일 / 어제 / 12/19 (금), with the time when there is one. */
export function dueLabel(card: Card, now: KstNow) {
  if (!card.due_date) return "";
  const names: Record<string, string> = {
    [now.date]: "오늘", [addDays(now.date, 1)]: "내일", [addDays(now.date, -1)]: "어제",
  };
  const [, m, d] = card.due_date.split("-").map(Number);
  const day = names[card.due_date] || `${m}/${d} (${WEEKDAYS[new Date(`${card.due_date}T00:00:00Z`).getUTCDay()]})`;
  return card.due_time ? `${day} ${card.due_time}` : day;
}

export function summarize(cards: Card[], now: KstNow) {
  const open = cards.filter((c) => c.status !== "done").sort(compareOpen);
  const overdue = open.filter((c) => isOverdue(c, now));
  const today = open.filter((c) => c.due_date === now.date && !isOverdue(c, now));
  return {
    counts: {
      overdue: overdue.length,
      today: today.length,
      doing: open.filter((c) => c.status === "doing").length,
      open: open.length,
      doneRecent: cards.length - open.length,
    },
    /** Overdue first, then due today: what needs attention now. */
    focus: [...overdue, ...today],
    lanes: LANES.map((lane) => ({ ...lane, open: open.filter((c) => c.lane === lane.id) })),
  };
}
