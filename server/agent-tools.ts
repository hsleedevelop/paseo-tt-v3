import { defineAgentTool, type AgentToolDefinition } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { CardDetail } from "../shared/dashboard";
import { kstIso, readDashboard } from "./dashboard";
import { linkFor, readLinks } from "./links";
import { ttv3 } from "./ttv3-api";

/**
 * Tools for agents in a workspace linked to TT v3 cards. Scope: only cards linked to the calling
 * agent's workspace, re-checked on every call. No delete and no lane change, so a confused agent
 * can at worst edit a card that is already about its own work.
 */

/** Card ids (open or done within 14 days) whose valid link points at this workspace. */
export async function linkedCardIds(workspaceId: string) {
  const [state, links] = await Promise.all([readDashboard(), readLinks()]);
  return state.cards.filter((c) => linkFor(links, c)?.workspaceId === workspaceId).map((c) => c.id);
}

const result = (value: unknown) => ({ text: JSON.stringify(value, null, 2), structuredContent: value });
const failure = (message: string) => ({ text: message, isError: true });

async function linkedCards(workspaceId: string | null) {
  if (!workspaceId) return [];
  const ids = await linkedCardIds(workspaceId);
  const state = await ttv3<{ projects: { id: number; name: string }[] }>("GET", "/api/state");
  const names = new Map(state.projects.map((p) => [p.id, p.name]));
  const cards = await Promise.all(ids.map((id) => ttv3<CardDetail>("GET", `/api/cards/${id}`)));
  return cards.map((c) => ({
    id: c.id, title: c.title, status: c.status, priority: c.priority, lane: c.lane,
    project: c.project_id === null ? null : names.get(c.project_id) ?? null,
    due_date: c.due_date, due_time: c.due_time, body: c.body,
  }));
}

const cardsTool = defineAgentTool({
  name: "tt_cards",
  title: "TT v3 카드 보기",
  description: "List the TT v3 to-do cards linked to this Paseo workspace: id, title, status (todo/doing/done), priority, lane, project, due date and time (KST), and body. Use it before updating a card.",
  input: z.object({}),
  async execute(_input, { agent }) {
    return result({ cards: await linkedCards(agent.workspaceId) });
  },
});

const updateTool = defineAgentTool({
  name: "tt_card_update",
  title: "TT v3 카드 수정",
  description: "Update one TT v3 card linked to this workspace. Change status, priority, title, due date/time, or body, or append a timestamped note to the body. Only do this when the user asks, or when they asked you to keep the card current. Cannot delete cards or move them between lanes.",
  input: z.object({
    card_id: z.number().int().positive(),
    status: z.enum(["todo", "doing", "done"]).optional(),
    priority: z.enum(["high", "medium", "low"]).optional(),
    title: z.string().min(1).max(200).optional(),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().describe("YYYY-MM-DD in KST, null to clear (also clears the time)"),
    due_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe("HH:MM 24h KST; needs a due date"),
    body: z.string().max(20000).optional().describe("Replaces the whole body"),
    append_note: z.string().min(1).max(2000).optional().describe("Appended to the body as a new line with a KST timestamp"),
  }),
  async execute({ card_id, append_note, ...changes }, { agent }) {
    if (!agent.workspaceId || !(await linkedCardIds(agent.workspaceId)).includes(card_id)) {
      return failure(`Card #${card_id} is not linked to this workspace. Call tt_cards to see the linked cards.`);
    }
    if (append_note && changes.body !== undefined) return failure("Use either body or append_note, not both.");
    const patch: Record<string, unknown> = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
    if (append_note) {
      const current = await ttv3<CardDetail>("GET", `/api/cards/${card_id}`);
      const stamp = kstIso(new Date()).slice(0, 16).replace("T", " ");
      patch.body = `${current.body.trimEnd()}${current.body.trim() ? "\n" : ""}[${stamp}] ${append_note.trim()}`.slice(0, 20000);
    }
    if (Object.keys(patch).length === 0) return failure("Nothing to change.");
    try {
      const card = await ttv3<CardDetail>("PATCH", `/api/cards/${card_id}`, patch);
      return result({ updated: { id: card.id, title: card.title, status: card.status, priority: card.priority, due_date: card.due_date, due_time: card.due_time } });
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  },
});

export const TT_TOOLS: AgentToolDefinition[] = [cardsTool, updateTool];
