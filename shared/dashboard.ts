import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const lane = z.enum(["home", "company"]);
const id = z.number().int().positive();

export const card = z.object({
  id: z.number().int(),
  lane,
  project_id: z.number().int().nullable(),
  title: z.string(),
  status: z.enum(["todo", "doing", "done"]),
  priority: z.enum(["high", "medium", "low"]),
  due_date: z.string().nullable(),
  due_time: z.string().nullable(),
  hasBody: z.boolean(),
  created_at: z.string(),
  done_at: z.string().nullable(),
});

export type Card = z.infer<typeof card>;

export const project = z.object({ id: z.number().int(), lane, name: z.string(), archived: z.boolean() });
export type Project = z.infer<typeof project>;

const link = z.object({ workspaceId: z.string(), workspaceName: z.string().nullable() });
export type CardLink = z.infer<typeof link>;

const dashboard = z.object({
  /** When the daemon read the database, ISO-8601 with the KST offset. */
  readAt: z.string(),
  doneWindowDays: z.number().int(),
  projects: z.array(project),
  /** Open cards plus cards done within doneWindowDays, the same set as TT v3 GET /api/state. */
  cards: z.array(card),
  /** Card id (as a string key) to its linked Paseo workspace. */
  links: z.record(z.string(), link),
});

export type Dashboard = z.infer<typeof dashboard>;

export const dashboardRpc = defineRpc({ name: "ttv3.dashboard", input: z.object({}), output: dashboard });

const cardDetail = card.omit({ hasBody: true }).extend({ body: z.string(), updated_at: z.string() });
export type CardDetail = z.infer<typeof cardDetail>;

export const getCardRpc = defineRpc({
  name: "ttv3.card",
  input: z.object({ id }),
  output: z.object({ card: cardDetail, link: link.nullable() }),
});

export const addCardRpc = defineRpc({
  name: "ttv3.add-card",
  input: z.object({ lane, title: z.string().trim().min(1).max(200) }),
  output: z.object({ id: z.number().int() }),
});

/** Only the fields that changed. `project_name` picks or creates a project in the card's lane. */
export const cardChanges = z.object({
  lane: lane.optional(),
  title: z.string().optional(),
  body: z.string().optional(),
  status: z.enum(["todo", "doing", "done"]).optional(),
  priority: z.enum(["high", "medium", "low"]).optional(),
  due_date: z.string().nullable().optional(),
  due_time: z.string().nullable().optional(),
  project_id: z.number().int().nullable().optional(),
  project_name: z.string().optional(),
});
export type CardChanges = z.infer<typeof cardChanges>;

export const updateCardRpc = defineRpc({ name: "ttv3.update-card", input: z.object({ id, changes: cardChanges }), output: z.object({ ok: z.literal(true) }) });
export const deleteCardRpc = defineRpc({ name: "ttv3.delete-card", input: z.object({ id }), output: z.object({ ok: z.literal(true) }) });

export const addProjectRpc = defineRpc({ name: "ttv3.add-project", input: z.object({ lane, name: z.string() }), output: z.object({ ok: z.literal(true) }) });
export const updateProjectRpc = defineRpc({
  name: "ttv3.update-project",
  input: z.object({ id, changes: z.object({ name: z.string().optional(), archived: z.boolean().optional() }) }),
  output: z.object({ ok: z.literal(true) }),
});
export const deleteProjectRpc = defineRpc({ name: "ttv3.delete-project", input: z.object({ id }), output: z.object({ ok: z.literal(true) }) });

export const workspacesRpc = defineRpc({
  name: "ttv3.workspaces",
  input: z.object({}),
  output: z.object({ workspaces: z.array(z.object({ id: z.string(), name: z.string(), project: z.string() })) }),
});

/** Linking also sets the card's TT v3 project to the workspace's Paseo project name (created in the card's lane if missing). */
export const linkCardRpc = defineRpc({
  name: "ttv3.link-card",
  input: z.object({ id, workspaceId: z.string().min(1).nullable() }),
  output: z.object({ projectId: z.number().int().nullable() }),
});

/** Creates an idle agent in the card's workspace; the client fills its composer with `prompt`. Nothing is sent. */
export const prepareTaskRpc = defineRpc({
  name: "ttv3.prepare-task",
  input: z.object({ id }),
  output: z.object({ agentId: z.string(), workspaceId: z.string(), prompt: z.string() }),
});

export const paseoProjectsRpc = defineRpc({
  name: "ttv3.paseo-projects",
  input: z.object({}),
  output: z.object({ projects: z.array(z.object({ id: z.string(), name: z.string(), path: z.string(), git: z.boolean() })) }),
});

/** Creates a Paseo workspace in a project, titled with the card, and links the card to it. */
export const createWorkspaceRpc = defineRpc({
  name: "ttv3.create-workspace",
  input: z.object({ id, projectId: z.string().min(1), mode: z.enum(["worktree", "directory"]) }),
  output: z.object({ workspaceId: z.string(), projectId: z.number().int().nullable() }),
});

const pillCard = z.object({ id: z.number().int(), title: z.string(), status: z.enum(["todo", "doing", "done"]), lane, project_id: z.number().int().nullable() });

/** Cards linked to one workspace (reverse of links.json), for the composer pill. */
export const workspaceCardsRpc = defineRpc({
  name: "ttv3.workspace-cards",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ cards: z.array(pillCard), suggestedTitle: z.string(), projectName: z.string() }),
});

/** Adds a card from a workspace: project set to the Paseo project, card linked to the workspace. */
export const addWorkspaceCardRpc = defineRpc({
  name: "ttv3.add-workspace-card",
  input: z.object({ workspaceId: z.string().min(1), lane, title: z.string().trim().min(1).max(200) }),
  output: z.object({ id: z.number().int() }),
});
