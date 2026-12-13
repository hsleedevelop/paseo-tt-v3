import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { card, project, type Dashboard } from "../shared/dashboard";
import { ttv3 } from "./ttv3-api";

const DONE_WINDOW_DAYS = 14;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export const defaultDbPath = () =>
  process.env.TT_V3_DB || join(homedir(), "Library", "Application Support", "hs-tt-v3", "data", "tt.sqlite3");

/** TT v3 stores timestamps as Python isoformat in KST ("2026-12-13T09:05:00+09:00"), so compare in that form. */
export function kstIso(at: Date) {
  return new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(0, 19) + "+09:00";
}

/** On the TT v3 Mac, reads the database read-only; on other Macs (no database file), reads GET /api/state. */
export async function readDashboard(path = defaultDbPath(), at = new Date()): Promise<Omit<Dashboard, "links">> {
  if (!process.env.TT_V3_DB && !existsSync(path)) return readViaApi(at);
  return readDatabase(path, at);
}

async function readViaApi(at: Date): Promise<Omit<Dashboard, "links">> {
  const state = await ttv3<{ doneWindowDays: number; projects: unknown[]; cards: (Record<string, unknown> & { body?: string })[] }>("GET", "/api/state");
  return {
    readAt: kstIso(at),
    doneWindowDays: state.doneWindowDays,
    projects: state.projects.map((p) => project.parse(p)),
    cards: state.cards.map(({ body, ...c }) => card.parse({ ...c, hasBody: Boolean(body) })),
  };
}

async function readDatabase(path: string, at: Date): Promise<Omit<Dashboard, "links">> {
  await stat(path).catch((cause: NodeJS.ErrnoException) => {
    throw new Error(
      cause.code === "ENOENT"
        ? "이 호스트에서 TT v3 데이터베이스를 찾을 수 없습니다."
        : "이 호스트에서 TT v3 데이터베이스에 접근할 수 없습니다.",
      { cause },
    );
  });

  const db = new DatabaseSync(path, { readOnly: true, timeout: 1000 });
  try {
    const version = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
    if (version?.user_version !== 1) throw new Error("TT v3 데이터베이스 버전이 이 플러그인과 다릅니다.");

    const since = kstIso(new Date(at.getTime() - DONE_WINDOW_DAYS * 24 * 60 * 60 * 1000));
    const projects = db.prepare("SELECT id, lane, name, archived FROM project ORDER BY lane, name COLLATE NOCASE").all()
      .map((row) => project.parse({ ...row, archived: Boolean(row.archived) }));
    const cards = db.prepare(`
      SELECT id, lane, project_id, title, status, priority, due_date, due_time, created_at, done_at, body <> '' AS hasBody
      FROM card WHERE status != 'done' OR done_at >= ? ORDER BY id
    `).all(since).map((row) => card.parse({ ...row, hasBody: Boolean(row.hasBody) }));

    return { readAt: kstIso(at), doneWindowDays: DONE_WINDOW_DAYS, projects, cards };
  } finally {
    db.close();
  }
}
