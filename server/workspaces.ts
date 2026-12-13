import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { CardDetail } from "../shared/dashboard";
import { linkFor, readLinks, updateLinks } from "./links";
import { ttv3 } from "./ttv3-api";

type Paseo = PluginHandlerContext["paseo"];

export async function listWorkspaces(paseo: Paseo) {
  const result = await paseo.workspaces.list({ sort: [{ key: "activity_at", direction: "desc" }], page: { limit: 200 } });
  return result.entries
    .filter((w) => !w.internal && !w.background && !w.archivingAt)
    .map((w) => ({ id: w.id, name: w.title || w.name || w.id, project: w.projectCustomName || w.projectDisplayName || "" }));
}

const LANE = { home: "홈프", company: "회프" } as const;
const PRIORITY = { high: "High", medium: "Medium", low: "Low" } as const;

export function taskPrompt(card: CardDetail, projectName: string | null) {
  const facts = [
    `레인: ${LANE[card.lane]}`,
    projectName && `프로젝트: ${projectName}`,
    card.due_date && `마감: ${card.due_date}${card.due_time ? ` ${card.due_time}` : ""}`,
    `우선순위: ${PRIORITY[card.priority]}`,
  ].filter(Boolean);
  return [`TT v3 카드 #${card.id}: ${card.title}`, facts.join(" · "), card.body.trim()].filter(Boolean).join("\n\n");
}

/**
 * An idle agent in the linked workspace, with the provider, model and mode of that workspace's
 * latest agent (Claude when it has none). No prompt is sent; the user reviews it and presses send.
 */
export async function prepareTask(paseo: Paseo, id: number) {
  const card = await ttv3<CardDetail>("GET", `/api/cards/${id}`);
  const link = linkFor(await readLinks(), card);
  if (!link) throw new Error("이 카드에 연결된 워크스페이스가 없습니다.");
  const workspace = paseo.workspaces.ref(link.workspaceId);
  const snapshot = await workspace.refresh();
  if (!snapshot || snapshot.archivingAt) throw new Error("연결된 워크스페이스를 찾을 수 없습니다. 다시 연결해 주세요.");

  const recent = await paseo.agents.list({
    filter: { workspaceId: link.workspaceId, includeArchived: true, excludeSubagents: true },
    sort: [{ key: "updated_at", direction: "desc" }],
    page: { limit: 1 },
  });
  const last = recent.entries[0]?.agent;
  const model = last?.model ?? last?.runtimeInfo?.model ?? null;
  const state = await ttv3<{ projects: { id: number; name: string }[] }>("GET", "/api/state");
  const projectName = state.projects.find((p) => p.id === card.project_id)?.name ?? null;

  const agent = await workspace.agents.create({
    config: {
      provider: last ? (model ? `${last.provider}/${model}` : last.provider) : "claude",
      modeId: last?.currentModeId ?? undefined,
      thinkingOptionId: last?.thinkingOptionId ?? undefined,
    },
    title: card.title.slice(0, 60),
    metadata: { "tt-v3.card": { id: card.id, createdAt: card.created_at } },
  });
  return { agentId: agent.id, workspaceId: link.workspaceId, prompt: taskPrompt(card, projectName) };
}

/**
 * Makes the card's TT v3 project match the Paseo project by name, in the card's lane.
 * TT v3 creates the project, or restores an archived one, when the name is new. Returns the card's project id.
 */
export async function syncCardProject(id: number, paseoProjectName: string | null | undefined) {
  const name = paseoProjectName?.trim().slice(0, 60).trim();
  if (!name) return (await ttv3<CardDetail>("GET", `/api/cards/${id}`)).project_id;
  return (await ttv3<CardDetail>("PATCH", `/api/cards/${id}`, { project_name: name })).project_id;
}

export async function listProjects(paseo: Paseo) {
  const result = await paseo.projects.list();
  return result.projects
    .map((p) => ({ id: p.projectId, name: p.projectCustomName || p.projectDisplayName, path: p.projectRootPath, git: p.projectKind === "git" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * worktree: a new branch and folder from the project, Paseo picks the names.
 * directory: the project folder itself, shared with any other workspace there.
 */
export async function createWorkspace(paseo: Paseo, input: { id: number; projectId: string; mode: "worktree" | "directory" }) {
  const card = await ttv3<CardDetail>("GET", `/api/cards/${input.id}`);
  const project = (await listProjects(paseo)).find((p) => p.id === input.projectId);
  if (!project) throw new Error("Paseo 프로젝트를 찾을 수 없습니다.");
  if (input.mode === "worktree" && !project.git) throw new Error("git 프로젝트가 아니어서 worktree를 만들 수 없습니다.");
  const workspace = await paseo.workspaces.create({
    title: card.title.slice(0, 60),
    metadata: { "tt-v3.card": { id: card.id, createdAt: card.created_at } },
    source: input.mode === "worktree"
      ? { kind: "worktree", projectId: project.id, cwd: project.path, action: "branch-off" }
      : { kind: "directory", projectId: project.id, path: project.path },
  });
  await updateLinks((links) => { links[String(card.id)] = { createdAt: card.created_at, workspaceId: workspace.id }; });
  return { workspaceId: workspace.id, projectId: await syncCardProject(card.id, project.name) };
}

async function workspaceInfo(paseo: Paseo, workspaceId: string) {
  const w = await paseo.workspaces.ref(workspaceId).refresh();
  if (!w || w.archivingAt) throw new Error("워크스페이스를 찾을 수 없습니다.");
  return { title: w.title || w.name || "", projectName: w.projectCustomName || w.projectDisplayName || "" };
}

/** Open cards plus recently done ones (the dashboard set) whose valid link points at this workspace. */
export async function workspaceCards(paseo: Paseo, workspaceId: string, cards: { id: number; title: string; status: "todo" | "doing" | "done"; lane: "home" | "company"; project_id: number | null; created_at: string }[]) {
  const links = await readLinks();
  const info = await workspaceInfo(paseo, workspaceId);
  return {
    cards: cards.filter((c) => linkFor(links, c)?.workspaceId === workspaceId).map(({ id, title, status, lane, project_id }) => ({ id, title, status, lane, project_id })),
    suggestedTitle: info.title.slice(0, 200),
    projectName: info.projectName,
  };
}

export async function addWorkspaceCard(paseo: Paseo, input: { workspaceId: string; lane: "home" | "company"; title: string }) {
  const info = await workspaceInfo(paseo, input.workspaceId);
  const card = await ttv3<CardDetail>("POST", "/api/cards", { lane: input.lane, title: input.title });
  await updateLinks((links) => { links[String(card.id)] = { createdAt: card.created_at, workspaceId: input.workspaceId }; });
  await syncCardProject(card.id, info.projectName);
  return { id: card.id };
}
