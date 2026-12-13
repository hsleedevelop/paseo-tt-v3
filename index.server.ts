import type { PluginServerContext } from "@getpaseo/plugin/server";
import { linkedCardIds, TT_TOOLS } from "./server/agent-tools";
import { readDashboard } from "./server/dashboard";
import { linkFor, readLinks, updateLinks } from "./server/links";
import { ttv3 } from "./server/ttv3-api";
import { addWorkspaceCard, createWorkspace, listProjects, listWorkspaces, prepareTask, syncCardProject, workspaceCards } from "./server/workspaces";
import {
  addCardRpc, addProjectRpc, dashboardRpc, deleteCardRpc, deleteProjectRpc, getCardRpc, linkCardRpc,
  addWorkspaceCardRpc, createWorkspaceRpc, paseoProjectsRpc, workspaceCardsRpc, prepareTaskRpc, updateCardRpc, updateProjectRpc, workspacesRpc, type CardDetail,
} from "./shared/dashboard";

const ok = { ok: true as const };

export default function contribute(server: PluginServerContext) {
  server.handle(dashboardRpc, async (_input, { paseo }) => {
    const [state, links] = await Promise.all([readDashboard(), readLinks()]);
    const linked = state.cards.flatMap((c) => {
      const found = linkFor(links, c);
      return found ? [[String(c.id), found.workspaceId] as const] : [];
    });
    // Workspace names are cosmetic; a daemon hiccup must not hide the cards.
    const names = linked.length ? await listWorkspaces(paseo).catch(() => []) : [];
    const byId = new Map(names.map((w) => [w.id, w.name]));
    return { ...state, links: Object.fromEntries(linked.map(([id, ws]) => [id, { workspaceId: ws, workspaceName: byId.get(ws) ?? null }])) };
  });

  server.handle(getCardRpc, async ({ id }, { paseo }) => {
    const card = await ttv3<CardDetail>("GET", `/api/cards/${id}`);
    const found = linkFor(await readLinks(), card);
    if (!found) return { card, link: null };
    const workspace = await paseo.workspaces.ref(found.workspaceId).refresh().catch(() => null);
    const name = workspace && !workspace.archivingAt ? workspace.title || workspace.name || workspace.id : null;
    return { card, link: { workspaceId: found.workspaceId, workspaceName: name } };
  });

  server.handle(addCardRpc, async (input) => ({ id: (await ttv3<{ id: number }>("POST", "/api/cards", input)).id }));
  server.handle(updateCardRpc, async ({ id, changes }) => (await ttv3("PATCH", `/api/cards/${id}`, changes), ok));
  server.handle(deleteCardRpc, async ({ id }) => {
    await ttv3("DELETE", `/api/cards/${id}`);
    await updateLinks((links) => { delete links[String(id)]; });
    return ok;
  });

  server.handle(addProjectRpc, async (input) => (await ttv3("POST", "/api/projects", input), ok));
  server.handle(updateProjectRpc, async ({ id, changes }) => (await ttv3("PATCH", `/api/projects/${id}`, changes), ok));
  server.handle(deleteProjectRpc, async ({ id }) => (await ttv3("DELETE", `/api/projects/${id}`), ok));

  server.handle(workspacesRpc, async (_input, { paseo }) => ({ workspaces: await listWorkspaces(paseo) }));
  server.handle(linkCardRpc, async ({ id, workspaceId }, { paseo }) => {
    const card = await ttv3<CardDetail>("GET", `/api/cards/${id}`);
    if (!workspaceId) {
      await updateLinks((links) => { delete links[String(id)]; });
      return { projectId: card.project_id };
    }
    const workspace = await paseo.workspaces.ref(workspaceId).refresh();
    if (!workspace || workspace.archivingAt) throw new Error("워크스페이스를 찾을 수 없습니다.");
    await updateLinks((links) => { links[String(id)] = { createdAt: card.created_at, workspaceId }; });
    return { projectId: await syncCardProject(id, workspace.projectCustomName || workspace.projectDisplayName) };
  });
  server.handle(paseoProjectsRpc, async (_input, { paseo }) => ({ projects: await listProjects(paseo) }));
  server.handle(createWorkspaceRpc, (input, { paseo }) => createWorkspace(paseo, input));
  server.handle(workspaceCardsRpc, async ({ workspaceId }, { paseo }) => workspaceCards(paseo, workspaceId, (await readDashboard()).cards));
  server.handle(addWorkspaceCardRpc, (input, { paseo }) => addWorkspaceCard(paseo, input));
  server.handle(prepareTaskRpc, ({ id }, { paseo }) => prepareTask(paseo, id));

  // Agents in a workspace with linked cards get the TT tools and one line saying which cards.
  server.addHook("agent.open.before", async ({ request }) => {
    if (request.background || request.purpose !== "interactive" || !request.workspaceId || !request.capabilities.tools) return;
    try {
      const ids = await linkedCardIds(request.workspaceId);
      if (ids.length === 0) return;
      const note = `이 Paseo 워크스페이스는 TT v3 카드 ${ids.map((id) => `#${id}`).join(", ")}에 연결돼 있습니다. `
        + "사용자가 카드 확인이나 수정을 요청하면 tt_cards로 읽고 tt_card_update로 고치세요. 요청 없이 카드를 바꾸지 마세요.";
      return {
        ...request,
        tools: [...(request.tools ?? []), ...TT_TOOLS],
        ...(request.capabilities.appendSystemPrompt ? { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), note] } : {}),
      };
    } catch (error) {
      // TT v3 or the links file being unreadable must never block an agent from opening.
      console.error("[tt-v3] agent.open.before failed:", error);
      return;
    }
  });
  return () => {};
}
