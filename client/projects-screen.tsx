import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { addProjectRpc, dashboardRpc, deleteProjectRpc, updateProjectRpc, type Project } from "../shared/dashboard";
import { LANES, type Lane } from "../shared/model";
import { Button, ConfirmButton, ErrorText, Input, statusColor, ui, type Colors } from "./ui";

export function ProjectsScreen({ theme, layout, openScreen }: PluginScreenProps) {
  const { colors } = theme;
  const read = useRpc(dashboardRpc);
  const query = useQuery({ queryKey: ["tt-v3", "dashboard"], queryFn: () => read({}), retry: false });
  const projects = query.data?.projects ?? [];
  const counts = (pid: number) => {
    const mine = (query.data?.cards ?? []).filter((c) => c.project_id === pid);
    return { todo: mine.filter((c) => c.status === "todo").length, doing: mine.filter((c) => c.status === "doing").length, done: mine.filter((c) => c.status === "done").length };
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface0 }]}>
      <View style={[ui.header, { borderColor: colors.border }]}>
        <Button colors={colors} label="← 대시보드" onPress={() => openScreen({ screenId: "dashboard" })} />
        <Text style={[ui.title, styles.grow, { color: colors.foreground }]}>프로젝트 관리</Text>
      </View>
      {!query.data ? (
        <View style={styles.center}>
          {query.isError ? <ErrorText colors={colors} error={query.error} /> : <ActivityIndicator color={colors.accent} accessibilityLabel="프로젝트 불러오는 중" />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { padding: layout.compact ? 12 : 20 }]}>
          {LANES.map((lane) => (
            <View key={lane.id} style={styles.lane}>
              <Text accessibilityRole="header" style={[styles.laneTitle, { color: colors.foreground }]}>{lane.label}</Text>
              <NewProject colors={colors} lane={lane.id} />
              <View style={styles.grid}>
                {projects.filter((p) => p.lane === lane.id).map((p) => (
                  <ProjectTile key={p.id} colors={colors} project={p} counts={counts(p.id)}
                    onOpen={() => openScreen({ screenId: "project", params: { id: String(p.id) } })} />
                ))}
              </View>
            </View>
          ))}
          <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
            카드가 하나라도 남은 프로젝트(오래된 완료 카드 포함)는 지울 수 없어 보관만 됩니다.
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["tt-v3"] });
}

function NewProject({ colors, lane }: { colors: Colors; lane: Lane }) {
  const add = useRpc(addProjectRpc);
  const refresh = useRefresh();
  const [name, setName] = useState("");
  const mutation = useMutation({ mutationFn: () => add({ lane, name: name.trim() }), onSuccess: () => { setName(""); void refresh(); } });
  return (
    <View style={styles.rowWrap}>
      <View style={ui.row}>
        <Input colors={colors} style={styles.grow} value={name} maxLength={60} placeholder="새 프로젝트" onChangeText={setName}
          onSubmitEditing={() => name.trim() && mutation.mutate()} accessibilityLabel="새 프로젝트 이름" />
        <Button colors={colors} label="추가" disabled={!name.trim() || mutation.isPending} onPress={() => mutation.mutate()} />
      </View>
      <ErrorText colors={colors} error={mutation.error} />
    </View>
  );
}

function ProjectTile({ colors, project, counts, onOpen }: {
  colors: Colors; project: Project; counts: { todo: number; doing: number; done: number }; onOpen(): void;
}) {
  const update = useRpc(updateProjectRpc);
  const remove = useRpc(deleteProjectRpc);
  const refresh = useRefresh();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const rename = useMutation({ mutationFn: () => update({ id: project.id, changes: { name: name.trim() } }), onSuccess: () => { setEditing(false); void refresh(); } });
  const archive = useMutation({ mutationFn: () => update({ id: project.id, changes: { archived: !project.archived } }), onSuccess: refresh });
  const destroy = useMutation({ mutationFn: () => remove({ id: project.id }), onSuccess: refresh });
  const stats = [
    { label: "할 일", value: counts.todo, color: statusColor(colors, "todo") },
    { label: "진행 중", value: counts.doing, color: statusColor(colors, "doing") },
    { label: "완료", value: counts.done, color: statusColor(colors, "done") },
  ];

  return (
    <View style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface1, opacity: project.archived ? 0.6 : 1 }]}>
      {editing ? (
        <View style={styles.tileBody}>
          <Input colors={colors} value={name} maxLength={60} onChangeText={setName} accessibilityLabel="프로젝트 이름" />
          <View style={ui.row}>
            <Button colors={colors} tone="primary" label="저장" disabled={!name.trim() || name.trim() === project.name || rename.isPending} onPress={() => rename.mutate()} />
            <Button colors={colors} label="취소" onPress={() => { setEditing(false); setName(project.name); }} />
          </View>
        </View>
      ) : (
        <Pressable accessibilityRole="link" accessibilityHint="프로젝트 보드 열기" onPress={onOpen}
          style={({ pressed }) => [styles.tileBody, pressed && { backgroundColor: colors.surface2 }]}>
          <Text numberOfLines={2} style={[styles.tileTitle, { color: colors.foreground }]}># {project.name}</Text>
          {project.archived && <Text style={[ui.meta, { color: colors.foregroundMuted }]}>보관됨</Text>}
          <View style={styles.stats}>
            {stats.map((st) => (
              <View key={st.label} style={styles.stat}>
                <Text style={[styles.statValue, { color: st.value ? st.color : colors.foregroundMuted }]}>{st.value}</Text>
                <Text style={[ui.meta, { color: colors.foregroundMuted }]}>{st.label}</Text>
              </View>
            ))}
          </View>
        </Pressable>
      )}
      <View style={[styles.tileActions, { borderColor: colors.border }]}>
        <Button colors={colors} tone="link" label="이름 변경" onPress={() => setEditing(true)} />
        <Button colors={colors} tone="link" label={project.archived ? "복원" : "보관"} disabled={archive.isPending} onPress={() => archive.mutate()} />
        <ConfirmButton colors={colors} label="삭제" confirmLabel="삭제 확인" disabled={destroy.isPending} onConfirm={() => destroy.mutate()} />
      </View>
      <View style={styles.tileError}><ErrorText colors={colors} error={rename.error ?? archive.error ?? destroy.error} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  grow: { flex: 1, minWidth: 120 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  body: { gap: 20 },
  lane: { gap: 8 },
  laneTitle: { fontSize: 14, fontWeight: "600" },
  rowWrap: { gap: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: { flexGrow: 1, flexBasis: 240, maxWidth: 420, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tileBody: { gap: 8, padding: 14 },
  tileTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  stats: { flexDirection: "row", gap: 18, marginTop: 4 },
  stat: { gap: 2 },
  statValue: { fontSize: 20, fontWeight: "700" },
  tileActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 6, paddingVertical: 4, borderTopWidth: StyleSheet.hairlineWidth },
  tileError: { paddingHorizontal: 14 },
});
