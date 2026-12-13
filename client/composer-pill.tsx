import type { PluginComposerPillItemProps, PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ComposerPill } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { addWorkspaceCardRpc, updateCardRpc, workspaceCardsRpc } from "../shared/dashboard";
import { LANES, type Lane } from "../shared/model";
import { TT_V3_URL } from "./dashboard-screen";
import { Button, Chips, ErrorText, Input, statusColor, ui } from "./ui";
import { openExternal } from "./web";

const STATUSES = [{ id: "todo", label: "할 일" }, { id: "doing", label: "진행 중" }, { id: "done", label: "완료" }] as const;
type Status = (typeof STATUSES)[number]["id"];

/** Shared by the pill and its popover so they read one cached result per workspace. */
function useWorkspaceCards(workspaceId: string) {
  const read = useRpc(workspaceCardsRpc);
  return useQuery({ queryKey: ["tt-v3", "workspace-cards", workspaceId], queryFn: () => read({ workspaceId }), staleTime: 30_000, retry: false });
}

export function TtPill({ workspaceId, openPopover }: PluginComposerPillItemProps) {
  const query = useWorkspaceCards(workspaceId);
  const cards = query.data?.cards ?? [];
  // A workspace the plugin cannot read (archived, daemon hiccup) shows no pill rather than an error.
  if (query.isError) return null;
  const label = cards.length === 0 ? "+ TT" : cards.length === 1 ? `TT #${cards[0].id}` : `TT ${cards.length}`;
  const title = cards.length === 0 ? "이 작업을 TT v3 카드로 추가" : cards.map((c) => `#${c.id} ${c.title}`).join("\n");
  return <ComposerPill icon="ListTodo" label={label} title={title} onPress={() => openPopover(TtPopover)} />;
}

function TtPopover({ theme, workspaceId, close, openScreen }: PluginComposerPillPopoverProps) {
  const { colors } = theme;
  const queryClient = useQueryClient();
  const query = useWorkspaceCards(workspaceId);
  const update = useRpc(updateCardRpc);
  const add = useRpc(addWorkspaceCardRpc);
  const [lane, setLane] = useState<Lane>("company");
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tt-v3"] });
  const setStatus = useMutation({ mutationFn: (v: { id: number; status: Status }) => update({ id: v.id, changes: { status: v.status } }), onSuccess: refresh });
  const create = useMutation({ mutationFn: () => add({ workspaceId, lane, title: title.trim() }), onSuccess: () => { setTitle(""); setAdding(false); void refresh(); } });
  const data = query.data;
  const cards = data?.cards ?? [];
  const showForm = adding || (data !== undefined && cards.length === 0);
  useEffect(() => { if (data && !title) setTitle(data.suggestedTitle); }, [data]);

  return (
    <ScrollView style={styles.popover} contentContainerStyle={styles.body}>
      <View style={ui.row}>
        <View style={styles.grow}>
          <Text style={[styles.heading, { color: colors.foreground }]}>TT v3</Text>
          {data && (
            <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
              {cards.length ? `이 워크스페이스의 카드 ${cards.length}장` : "연결된 카드 없음"}{data.projectName ? ` · ${data.projectName}` : ""}
            </Text>
          )}
        </View>
        <Button colors={colors} tone="link" label="보드 열기" onPress={() => { close(); openScreen({ screenId: "dashboard" }); }} />
      </View>
      {!data ? (
        query.isError ? <ErrorText colors={colors} error={query.error} /> : <ActivityIndicator color={colors.accent} accessibilityLabel="TT v3 불러오는 중" />
      ) : (
        <>
          {cards.map((c) => (
            <View key={c.id} style={[styles.card, { borderColor: colors.border, borderLeftColor: statusColor(colors, c.status), backgroundColor: colors.surface1 }]}>
              <Text style={[ui.meta, { color: colors.foregroundMuted }]}>#{c.id} · {LANES.find((l) => l.id === c.lane)?.label}</Text>
              <Text numberOfLines={2} style={[styles.cardTitle, { color: colors.foreground }]}>{c.title}</Text>
              <Chips<Status> colors={colors} label={`#${c.id} 상태`} value={c.status} options={[...STATUSES]}
                tint={(s) => statusColor(colors, s)} onChange={(status) => setStatus.mutate({ id: c.id, status })} />
              <View style={[ui.row, styles.actions]}>
                <Button colors={colors} tone="link" label="카드 편집" onPress={() => { close(); openScreen({ screenId: "card", params: { id: String(c.id) } }); }} />
                {/* TT v3 web has no per-card URL; the project kanban is the closest board view. */}
                <Button colors={colors} tone="link" label="웹 보드에서 보기" onPress={() => void openExternal(c.project_id === null ? TT_V3_URL : `${TT_V3_URL}#/p/${c.project_id}`)} />
              </View>
            </View>
          ))}
          <ErrorText colors={colors} error={setStatus.error} />
          {showForm ? (
            <View style={styles.form}>
              <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
                이 작업을 카드로 추가합니다. 프로젝트는 {data.projectName ? `"${data.projectName}"` : "이 Paseo 프로젝트"}로 맞추고 이 워크스페이스에 연결합니다.
              </Text>
              <Chips<Lane> colors={colors} label="레인" value={lane} options={LANES} onChange={setLane} />
              <Input colors={colors} value={title} maxLength={200} onChangeText={setTitle} placeholder="카드 제목"
                onSubmitEditing={() => title.trim() && create.mutate()} accessibilityLabel="카드 제목" />
              <View style={ui.row}>
                <Button colors={colors} tone="primary" label={create.isPending ? "추가 중…" : "카드 추가"}
                  disabled={!title.trim() || create.isPending} onPress={() => create.mutate()} />
                {cards.length > 0 && <Button colors={colors} label="취소" onPress={() => setAdding(false)} />}
              </View>
              <ErrorText colors={colors} error={create.error} />
            </View>
          ) : (
            <View style={ui.row}>
              <Button colors={colors} tone="link" label="+ 카드 하나 더" onPress={() => setAdding(true)} />
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  popover: { maxHeight: 480, minWidth: 300 },
  body: { gap: 10, padding: 12 },
  heading: { fontSize: 17, fontWeight: "700" },
  card: { gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderLeftWidth: 3 },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  form: { gap: 8 },
  grow: { flex: 1 },
  actions: { gap: 4, marginLeft: -8 },
});
