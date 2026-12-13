import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const PLIST = join(homedir(), "Library", "LaunchAgents", "com.hsonpro.hs-tt-v3.plist");

const MESSAGES: Record<string, string> = {
  identity_required: "TT v3가 로그인을 받지 않았습니다. LaunchAgent의 허용 로그인을 확인해 주세요.",
  invalid_title: "제목은 1~200자로 써 주세요.",
  invalid_body: "본문은 20000자까지 쓸 수 있습니다.",
  invalid_name: "프로젝트 이름은 1~60자로 써 주세요.",
  invalid_lane: "레인을 확인해 주세요.",
  invalid_due_date: "마감일은 YYYY-MM-DD로 써 주세요.",
  invalid_due_time: "시각은 HH:MM(24시간)으로 써 주세요.",
  due_time_needs_date: "시각을 넣으려면 마감일이 있어야 합니다.",
  project_lane_mismatch: "프로젝트가 카드와 다른 레인에 있습니다.",
  project_exists: "같은 레인에 같은 이름의 프로젝트가 있습니다.",
  project_has_cards: "카드가 남아 있는 프로젝트는 지울 수 없습니다. 보관을 써 주세요.",
  card_not_found: "카드를 찾을 수 없습니다. 이미 지워졌을 수 있습니다.",
  project_not_found: "프로젝트를 찾을 수 없습니다.",
  store_unavailable: "TT v3 저장소를 지금 쓸 수 없습니다.",
};

/**
 * The login TT v3 itself enforces, read from its LaunchAgent each call so there is one copy.
 * Trust note: TT v3 gets this from Tailscale; here the only identity check is Paseo pairing.
 */
async function allowedLogin(plist = PLIST) {
  try {
    const { stdout } = await run("/usr/bin/plutil", ["-extract", "EnvironmentVariables.HS_TT_V3_ALLOWED_LOGIN", "raw", plist]);
    const login = stdout.trim();
    if (login) return login;
  } catch {
    // Missing plist or key: fall through to one message.
  }
  throw new Error("TT v3 LaunchAgent에서 허용 로그인을 읽지 못했습니다.");
}

/** TT v3 through Tailscale Serve, for daemons on other Macs in the tailnet. */
export const TT_V3_REMOTE = "https://hslees-macbook-pro.tail0e1250.ts.net:8448";

/**
 * Where this daemon reaches TT v3:
 * - TT_V3_URL: a preview server for local checks, or any explicit endpoint. No login header.
 * - the TT v3 Mac (its LaunchAgent exists): 127.0.0.1:18770 with the allowed login from the plist.
 * - any other Mac: TT_V3_REMOTE. Tailscale Serve adds the calling device's own login, so TT v3
 *   checks the real identity and no header is sent.
 */
export function endpoint(): { base: string; local: boolean } {
  if (process.env.TT_V3_URL) return { base: process.env.TT_V3_URL, local: false };
  if (existsSync(PLIST)) return { base: "http://127.0.0.1:18770", local: true };
  return { base: TT_V3_REMOTE, local: false };
}

/** Calls the TT v3 API so its validation and project rules apply to every write. */
export async function ttv3<T = Record<string, unknown>>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const { base, local } = endpoint();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (local) headers["Tailscale-User-Login"] = await allowedLogin();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), local ? 5000 : 10000);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal,
    });
  } catch (cause) {
    throw new Error("TT v3 서버에 연결하지 못했습니다.", { cause });
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  const data = (text ? JSON.parse(text) : {}) as T & { error?: string };
  if (!response.ok) {
    throw new Error(MESSAGES[data.error ?? ""] ?? `TT v3 요청이 실패했습니다 (${response.status} ${data.error ?? ""}).`);
  }
  return data;
}
