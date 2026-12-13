import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";

/**
 * Card to workspace links live on the Paseo side; TT v3 has no field for them.
 * TT v3 card ids are SQLite rowids without AUTOINCREMENT, so a deleted newest card's id can come back.
 * Each link keeps the card's created_at, and a link whose created_at no longer matches is ignored.
 */
const entry = z.object({ createdAt: z.string(), workspaceId: z.string() });
const file = z.object({ version: z.literal(1), links: z.record(z.string(), entry) });
export type LinkEntry = z.infer<typeof entry>;

export const linksPath = () => process.env.TT_V3_LINKS || join(homedir(), ".paseo", "plugin-data", "tt-v3", "links.json");

let queue: Promise<unknown> = Promise.resolve();

export async function readLinks(path = linksPath()): Promise<Record<string, LinkEntry>> {
  try {
    return file.parse(JSON.parse(await readFile(path, "utf8"))).links;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("TT v3 플러그인의 워크스페이스 연결 파일을 읽지 못했습니다.", { cause: error });
  }
}

/** Serialized read-modify-write with an atomic rename, so two quick edits cannot drop each other. */
export function updateLinks(change: (links: Record<string, LinkEntry>) => void, path = linksPath()) {
  const next = queue.then(async () => {
    const links = await readLinks(path);
    change(links);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 1, links }, null, 2) + "\n", { mode: 0o600 });
    await rename(tmp, path);
  });
  queue = next.catch(() => {});
  return next;
}

/** The link for this card, or null when none or when it belonged to an earlier card with the same id. */
export function linkFor(links: Record<string, LinkEntry>, card: { id: number; created_at: string }) {
  const found = links[String(card.id)];
  return found && found.createdAt === card.created_at ? found : null;
}
