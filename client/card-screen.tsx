import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useComposers, useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  createWorkspaceRpc, dashboardRpc, deleteCardRpc, getCardRpc, linkCardRpc, paseoProjectsRpc, prepareTaskRpc, updateCardRpc, workspacesRpc,
  type CardChanges, type CardDetail,
} from "../shared/dashboard";
import { addDays, kstNow, LANES, type Lane } from "../shared/model";
import { Button, Chips, ConfirmButton, ErrorText, Field, Input, statusColor, ui, type Colors } from "./ui";

const STATUSES = [{ id: "todo", label: "할 일" }, { id: "doing", label: "진행 중" }, { id: "done", label: "완료" }] as const;
const PRIORITIES = [{ id: "high", label: "High" }, { id: "medium", label: "Medium" }, { id: "low", label: "Low" }] as const;

type Draft = {
  title: string; lane: Lane; status: CardDetail["status"]; priority: CardDetail["priority"];
  due_date: string; due_time: string; project: string; newProject: string; body: string;
};

const toDraft = (c: CardDetail): Draft => ({
  title: c.title, lane: c.lane, status: c.status, priority: c.priority, due_date: c.due_date ?? "",
  due_time: c.due_time ?? "", project: c.project_id === null ? "none" : String(c.project_id), newProject: "", body: c.body,
});

/** Only what changed, in the shape TT v3 PATCH expects. */
function changes(card: CardDetail, d: Draft): CardChanges {
  const out: CardChanges = {};
  if (d.title.trim() !== card.title) out.title = d.title;
  if (d.lane !== card.lane) out.lane = d.lane;
  if (d.status !== card.status) out.status = d.status;
  if (d.priority !== card.priority) out.priority = d.priority;
  if (d.body !== card.body) out.body = d.body;
  const date = d.due_date.trim() || null;
  const time = d.due_time.trim() || null;
  if (date !== card.due_date) out.due_date = date;
  if (time !== card.due_time) out.due_time = time;
  if (d.newProject.trim()) out.project_name = d.newProject.trim();
  else {
    const pid = d.project === "none" ? null : Number(d.project);
    if (pid !== card.project_id) out.project_id = pid;
  }
  return out;
}

export function CardScreen({ theme, layout, params, openScreen, navigation }: PluginScreenProps) {
  const { colors } = theme;
  const id = Number(params.id);
  const queryClient = useQueryClient();
  const getCard = useRpc(getCardRpc);
  const readDashboard = useRpc(dashboardRpc);
  const query = useQuery({ queryKey: ["tt-v3", "card", id], queryFn: () => getCard({ id }), retry: false, enabled: id > 0 });
  const dashboard = useQuery({ queryKey: ["tt-v3", "dashboard"], queryFn: () => readDashboard({}), retry: false });
  const [draft, setDraft] = useState<Draft | null>(null);
  const card = query.data?.card;
  // Reset the form for a new card or after a save, not on every refetch, so unsaved edits survive.
  const synced = useRef<string | null>(null);
  const draftSaved = useRef(false);
  useEffect(() => {
    if (!card) return;
    const key = `${card.id}:${card.updated_at}`;
    if (synced.current === null || !synced.current.startsWith(`${card.id}:`) || draftSaved.current) {
      setDraft(toDraft(card));
      draftSaved.current = false;
    }
    synced.current = key;
  }, [card]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tt-v3"] });
  const back = () => openScreen({ screenId: "dashboard" });
  const update = useRpc(updateCardRpc);
  const remove = useRpc(deleteCardRpc);
  const save = useMutation({ mutationFn: (c: CardChanges) => update({ id, changes: c }), onSuccess: () => { draftSaved.current = true; void refresh(); } });
  const destroy = useMutation({ mutationFn: () => remove({ id }), onSuccess: () => { void refresh(); back(); } });

  const diff = card && draft ? changes(card, draft) : {};
  const dirty = Object.keys(diff).length > 0;
  const laneProjects = (dashboard.data?.projects ?? []).filter((p) => draft && p.lane === draft.lane && (!p.archived || String(p.id) === draft.project));
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  // Chip and quick-date choices save at once; title, body and typed fields still wait for 저장.
  // Only the chosen field is sent, so unsaved text edits stay in the draft.
  const instant = useMutation({
    mutationFn: (v: { changes: CardChanges; draft: Partial<Draft>; revert: Partial<Draft> }) => update({ id, changes: v.changes }),
    onMutate: (v) => set(v.draft),
    onError: (_e, v) => set(v.revert),
    onSuccess: () => void refresh(),
  });
  const choose = (changes: CardChanges, next: Partial<Draft>) => {
    if (!card || !draft) return;
    const revert = Object.fromEntries(Object.keys(next).map((k) => [k, draft[k as keyof Draft]])) as Partial<Draft>;
    instant.mutate({ changes, draft: next, revert });
  };
  const now = kstNow();

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface0 }]}>
      <View style={[ui.header, { borderColor: colors.border }]}>
        <Button colors={colors} label="← 대시보드" onPress={back} />
        <Text numberOfLines={1} style={[ui.title, styles.grow, { color: colors.foreground }]}>{card ? `카드 #${card.id}` : "카드"}</Text>
        <Button colors={colors} tone="primary" label={save.isPending ? "저장 중…" : "저장"} disabled={!dirty || save.isPending}
          onPress={() => save.mutate(diff)} />
      </View>
      {!card || !draft ? (
        <View style={styles.center}>
          {query.isError ? <ErrorText colors={colors} error={query.error} /> : <ActivityIndicator color={colors.accent} accessibilityLabel="카드 불러오는 중" />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { padding: layout.compact ? 12 : 20 }]}>
          <ErrorText colors={colors} error={save.error ?? instant.error} />
          <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
            {instant.isPending ? "저장 중…" : "레인·상태·우선순위·프로젝트·마감 버튼은 누르면 바로 저장됩니다. 제목·본문·직접 입력한 날짜와 시각은 저장을 눌러 주세요."}
          </Text>
          <Field colors={colors} label="제목">
            <Input colors={colors} value={draft.title} maxLength={200} onChangeText={(title) => set({ title })} accessibilityLabel="제목" />
          </Field>
          <Field colors={colors} label="레인">
            <Chips colors={colors} label="레인" value={draft.lane} options={LANES}
              onChange={(lane) => lane !== draft.lane && choose({ lane }, { lane, project: "none", newProject: "" })} />
          </Field>
          <Field colors={colors} label="상태">
            <Chips colors={colors} label="상태" value={draft.status} options={[...STATUSES]} tint={(s) => statusColor(colors, s)} onChange={(status) => status !== draft.status && choose({ status }, { status })} />
          </Field>
          <Field colors={colors} label="우선순위">
            <Chips colors={colors} label="우선순위" value={draft.priority} options={[...PRIORITIES]} onChange={(priority) => priority !== draft.priority && choose({ priority }, { priority })} />
          </Field>
          <Field colors={colors} label="마감 (KST)">
            <View style={ui.row}>
              <Input colors={colors} style={styles.date} value={draft.due_date} placeholder="YYYY-MM-DD" maxLength={10}
                onChangeText={(due_date) => set({ due_date, ...(due_date ? {} : { due_time: "" }) })} accessibilityLabel="마감일" />
              <Input colors={colors} style={styles.time} value={draft.due_time} placeholder="HH:MM" maxLength={5}
                editable={Boolean(draft.due_date)} onChangeText={(due_time) => set({ due_time })} accessibilityLabel="마감 시각" />
              <Button colors={colors} label="오늘" onPress={() => choose({ due_date: now.date }, { due_date: now.date })} />
              <Button colors={colors} label="내일" onPress={() => choose({ due_date: addDays(now.date, 1) }, { due_date: addDays(now.date, 1) })} />
              <Button colors={colors} label="없음" onPress={() => choose({ due_date: null }, { due_date: "", due_time: "" })} />
            </View>
          </Field>
          <Field colors={colors} label="프로젝트">
            <Chips colors={colors} label="프로젝트" value={draft.newProject.trim() ? "__new" : draft.project}
              options={[{ id: "none", label: "없음" }, ...laneProjects.map((p) => ({ id: String(p.id), label: p.archived ? `${p.name} (보관)` : p.name }))]}
              onChange={(project) => project !== draft.project && choose({ project_id: project === "none" ? null : Number(project) }, { project, newProject: "" })} />
            <Input colors={colors} value={draft.newProject} maxLength={60} placeholder="새 프로젝트 이름 (이 레인에 만듭니다)"
              onChangeText={(newProject) => set({ newProject })} accessibilityLabel="새 프로젝트 이름" />
          </Field>
          <Field colors={colors} label="본문">
            <Input colors={colors} style={styles.bodyInput} value={draft.body} multiline maxLength={20000}
              onChangeText={(body) => set({ body })} accessibilityLabel="본문" textAlignVertical="top" />
          </Field>

          <WorkspaceSection colors={colors} id={id} card={card} link={query.data?.link ?? null}
            dirty={dirty} navigation={navigation} onChanged={refresh}
            onProjectSynced={(pid) => set({ project: pid === null ? "none" : String(pid), newProject: "" })} />

          <View style={[styles.danger, { borderColor: colors.border }]}>
            <ErrorText colors={colors} error={destroy.error} />
            <ConfirmButton colors={colors} label="카드 삭제" confirmLabel="완전히 삭제" disabled={destroy.isPending} onConfirm={() => destroy.mutate()} />
            <Text style={[ui.meta, { color: colors.foregroundMuted }]}>휴지통이 없어 되돌릴 수 없습니다.</Text>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function WorkspaceSection({ colors, id, card, link, dirty, navigation, onChanged, onProjectSynced }: {
  colors: Colors; id: number; card: CardDetail; link: { workspaceId: string; workspaceName: string | null } | null;
  dirty: boolean; navigation: PluginScreenProps["navigation"]; onChanged(): void; onProjectSynced(projectId: number | null): void;
}) {
  const listWorkspaces = useRpc(workspacesRpc);
  const linkCard = useRpc(linkCardRpc);
  const prepare = useRpc(prepareTaskRpc);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const [pickMode, setPickMode] = useState<"existing" | "new">("existing");
  const [task, setTask] = useState<{ agentId: string; workspaceId: string; prompt: string } | null>(null);
  const workspaces = useQuery({ queryKey: ["tt-v3", "workspaces"], queryFn: () => listWorkspaces({}), enabled: picking && pickMode === "existing", retry: false });
  const relink = useMutation({
    mutationFn: (workspaceId: string | null) => linkCard({ id, workspaceId }),
    onSuccess: (result, workspaceId) => {
      setPicking(false);
      if (workspaceId) onProjectSynced(result.projectId);
      onChanged();
    },
  });
  const start = useMutation({ mutationFn: () => prepare({ id }), onSuccess: setTask });
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (workspaces.data?.workspaces ?? []).filter((w) => !q || `${w.name} ${w.project}`.toLowerCase().includes(q)).slice(0, 30);
  }, [workspaces.data, search]);
  const missing = link && link.workspaceName === null;

  return (
    <View style={[styles.section, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.foreground }]}>Paseo 워크스페이스</Text>
      <Text style={{ color: missing ? colors.statusDanger : link ? colors.foreground : colors.foregroundMuted }}>
        {!link ? "연결 안 됨" : missing ? "연결된 워크스페이스를 찾을 수 없습니다. 다시 연결해 주세요." : `🔗 ${link.workspaceName}`}
      </Text>
      <View style={ui.row}>
        {link && !missing && navigation && (
          <Button colors={colors} label="워크스페이스 열기" onPress={() => navigation.openWorkspace({ workspaceId: link.workspaceId })} />
        )}
        {link && !missing && (
          <Button colors={colors} tone="primary" label={start.isPending || task ? "준비 중…" : "이 카드로 작업 시작"}
            disabled={start.isPending || Boolean(task) || dirty} onPress={() => start.mutate()} />
        )}
        <Button colors={colors} label={link ? "다른 워크스페이스로" : "워크스페이스 연결"} onPress={() => setPicking((v) => !v)} />
        {link && <Button colors={colors} label="연결 해제" disabled={relink.isPending} onPress={() => relink.mutate(null)} />}
      </View>
      {dirty && link && !missing && (
        <Text style={[ui.meta, { color: colors.foregroundMuted }]}>저장하지 않은 수정이 있습니다. 저장한 뒤 작업을 시작해 주세요.</Text>
      )}
      <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
        연결하면 카드의 프로젝트가 그 Paseo 프로젝트 이름으로 바뀝니다(없으면 이 레인에 만듭니다). 작업 시작은 그 워크스페이스에 새 에이전트를 만들고 카드 내용을 작성창에 넣습니다. 보내기는 직접 누르셔야 시작됩니다.
      </Text>
      <ErrorText colors={colors} error={relink.error ?? start.error} />
      {task && (
        <ComposerPrefill colors={colors} task={task} navigation={navigation} onDone={() => setTask(null)} />
      )}
      {picking && (
        <View style={styles.picker}>
          <Chips<"existing" | "new"> colors={colors} label="연결 방법" value={pickMode} onChange={setPickMode}
            options={[{ id: "existing", label: "기존 워크스페이스" }, { id: "new", label: "프로젝트에서 새로 만들기" }]} />
          {pickMode === "new" ? (
            <NewWorkspace colors={colors} id={id} onCreated={(projectId) => { setPicking(false); onProjectSynced(projectId); onChanged(); }} />
          ) : (
            <>
              <Input colors={colors} value={search} onChangeText={setSearch} placeholder="워크스페이스·프로젝트 검색" accessibilityLabel="워크스페이스 검색" />
              {workspaces.isPending ? <ActivityIndicator color={colors.accent} /> : <ErrorText colors={colors} error={workspaces.error} />}
              {workspaces.data && shown.length === 0 && (
                <Text style={[ui.meta, { color: colors.foregroundMuted }]}>맞는 워크스페이스가 없습니다. "프로젝트에서 새로 만들기"를 써 주세요.</Text>
              )}
              {shown.map((w) => (
                <Pressable key={w.id} accessibilityRole="button" disabled={relink.isPending} onPress={() => relink.mutate(w.id)}
                  style={({ pressed }) => [styles.option, { borderColor: colors.border, backgroundColor: pressed ? colors.surface2 : colors.surface0 }]}>
                  <Text numberOfLines={1} style={{ color: colors.foreground }}>{w.name}{link?.workspaceId === w.id ? "  ✓" : ""}</Text>
                  <Text numberOfLines={1} style={[ui.meta, { color: colors.foregroundMuted }]}>{w.project}</Text>
                </Pressable>
              ))}
            </>
          )}
        </View>
      )}
      <Text style={[ui.meta, { color: colors.foregroundMuted }]}>카드 생성: {card.created_at.slice(0, 16).replace("T", " ")}</Text>
    </View>
  );
}

/** Pick a Paseo project, then make a worktree (new branch) or use the project folder itself. */
function NewWorkspace({ colors, id, onCreated }: { colors: Colors; id: number; onCreated(projectId: number | null): void }) {
  const listProjects = useRpc(paseoProjectsRpc);
  const create = useRpc(createWorkspaceRpc);
  const projects = useQuery({ queryKey: ["tt-v3", "paseo-projects"], queryFn: () => listProjects({}), retry: false });
  const [search, setSearch] = useState("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [mode, setMode] = useState<"worktree" | "directory">("worktree");
  const chosen = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const mutation = useMutation({
    mutationFn: () => create({ id, projectId: projectId!, mode: chosen?.git ? mode : "directory" }),
    onSuccess: (result) => onCreated(result.projectId),
  });
  const q = search.trim().toLowerCase();
  const shown = (projects.data?.projects ?? []).filter((p) => !q || `${p.name} ${p.path}`.toLowerCase().includes(q)).slice(0, 30);

  return (
    <View style={styles.picker}>
      {chosen ? (
        <>
          <View style={ui.row}>
            <Text numberOfLines={1} style={[styles.grow, { color: colors.foreground }]}>{chosen.name}</Text>
            <Button colors={colors} label="다른 프로젝트" onPress={() => setProjectId(null)} />
          </View>
          <Text numberOfLines={1} style={[ui.meta, { color: colors.foregroundMuted }]}>{chosen.path}</Text>
          {chosen.git ? (
            <Chips<"worktree" | "directory"> colors={colors} label="워크스페이스 종류" value={mode} onChange={setMode}
              options={[{ id: "worktree", label: "새 worktree (새 브랜치)" }, { id: "directory", label: "프로젝트 폴더 그대로" }]} />
          ) : (
            <Text style={[ui.meta, { color: colors.foregroundMuted }]}>git 프로젝트가 아니어서 프로젝트 폴더에 만듭니다.</Text>
          )}
          <View style={ui.row}>
            <Button colors={colors} tone="primary" label={mutation.isPending ? "만드는 중…" : "만들고 연결"} disabled={mutation.isPending}
              onPress={() => mutation.mutate()} />
          </View>
          <ErrorText colors={colors} error={mutation.error} />
        </>
      ) : (
        <>
          <Input colors={colors} value={search} onChangeText={setSearch} placeholder="Paseo 프로젝트 검색" accessibilityLabel="프로젝트 검색" />
          {projects.isPending ? <ActivityIndicator color={colors.accent} /> : <ErrorText colors={colors} error={projects.error} />}
          {shown.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => { setProjectId(p.id); setMode(p.git ? "worktree" : "directory"); }}
              style={({ pressed }) => [styles.option, { borderColor: colors.border, backgroundColor: pressed ? colors.surface2 : colors.surface0 }]}>
              <Text numberOfLines={1} style={{ color: colors.foreground }}>{p.name}{p.git ? "" : "  (git 아님)"}</Text>
              <Text numberOfLines={1} style={[ui.meta, { color: colors.foregroundMuted }]}>{p.path}</Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}

/**
 * Waits until the client knows the new agent, fills its composer once and focuses it; focus()
 * opens the agent's tab. On failure the task stays: the prompt is shown to copy and the same agent
 * can be retried or opened, so no second agent is created.
 */
function ComposerPrefill({ colors, task, navigation, onDone }: {
  colors: Colors; task: { agentId: string; prompt: string }; navigation: PluginScreenProps["navigation"]; onDone(): void;
}) {
  const composer = useComposers({ agentId: task.agentId })[0];
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const filled = useRef(-1);
  useEffect(() => {
    if (!composer || filled.current === attempt) return;
    filled.current = attempt;
    composer.setPrompt(task.prompt);
    composer.focus({ selection: { start: task.prompt.length, end: task.prompt.length } }).then(onDone, (error: unknown) => {
      setFailed(`작성창에 넣지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
    });
  }, [composer, attempt]);
  useEffect(() => {
    if (composer || failed) return;
    const timer = setTimeout(() => setFailed("새 에이전트의 작성창을 찾지 못했습니다."), 10_000);
    return () => clearTimeout(timer);
  }, [composer, failed, attempt]);
  if (!failed) return <Text style={[ui.meta, { color: colors.foregroundMuted }]}>작성창에 카드 내용을 넣는 중…</Text>;
  return (
    <View style={styles.fallback}>
      <ErrorText colors={colors} error={failed} />
      <Text style={[ui.meta, { color: colors.foregroundMuted }]}>에이전트는 만들어졌고 아무것도 보내지 않았습니다. 아래 내용을 붙여 넣으셔도 됩니다.</Text>
      <Text selectable style={[styles.prompt, { color: colors.foreground, borderColor: colors.border }]}>{task.prompt}</Text>
      <View style={ui.row}>
        <Button colors={colors} label="다시 넣기" onPress={() => { setFailed(null); setAttempt((n) => n + 1); }} />
        {navigation && <Button colors={colors} label="에이전트 열기" onPress={() => navigation.openAgent({ agentId: task.agentId })} />}
        <Button colors={colors} label="닫기" onPress={onDone} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  grow: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  body: { gap: 16 },
  date: { width: 130 },
  time: { width: 80 },
  bodyInput: { minHeight: 140 },
  section: { gap: 10, padding: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 14, fontWeight: "600" },
  picker: { gap: 6 },
  option: { gap: 2, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  fallback: { gap: 8 },
  prompt: { padding: 8, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, fontSize: 13, lineHeight: 19 },
  danger: { gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
