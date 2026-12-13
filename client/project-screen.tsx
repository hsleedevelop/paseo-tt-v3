import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { dashboardRpc, type Card } from "../shared/dashboard";
import { compareOpen, dueLabel, isOverdue, kstNow, LANES } from "../shared/model";
import { TT_V3_URL } from "./dashboard-screen";
import { Button, ErrorText, statusColor, ui, type Colors } from "./ui";
import { openExternal } from "./web";

const COLUMNS = [{ id: "todo", label: "할 일" }, { id: "doing", label: "진행 중" }, { id: "done", label: "완료" }] as const;

/** One project's cards in three status columns, like the TT v3 web kanban. Done shows the last 14 days. */
export function ProjectScreen({ theme, layout, params, openScreen }: PluginScreenProps) {
  const { colors } = theme;
  const id = Number(params.id);
  const read = useRpc(dashboardRpc);
  const query = useQuery({ queryKey: ["tt-v3", "dashboard"], queryFn: () => read({}), refetchInterval: 60_000, retry: false });
  const project = query.data?.projects.find((p) => p.id === id);
  const cards = (query.data?.cards ?? []).filter((c) => c.project_id === id);
  const column = (status: Card["status"]) => {
    const mine = cards.filter((c) => c.status === status);
    return status === "done" ? mine.sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "")) : mine.sort(compareOpen);
  };
  const now = kstNow();

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface0 }]}>
      <View style={[ui.header, { borderColor: colors.border }]}>
        <Button colors={colors} label="← 프로젝트" onPress={() => openScreen({ screenId: "projects" })} />
        <View style={styles.grow}>
          <Text numberOfLines={1} style={[ui.title, { color: colors.foreground }]}># {project?.name ?? "프로젝트"}</Text>
          {project && (
            <Text style={[ui.meta, { color: colors.foregroundMuted }]}>
              {LANES.find((l) => l.id === project.lane)?.label}{project.archived ? " · 보관됨" : ""}
            </Text>
          )}
        </View>
        <Button colors={colors} tone="link" label="웹 보드" onPress={() => void openExternal(`${TT_V3_URL}#/p/${id}`)} />
      </View>
      {!query.data ? (
        <View style={styles.center}>
          {query.isError ? <ErrorText colors={colors} error={query.error} /> : <ActivityIndicator color={colors.accent} accessibilityLabel="프로젝트 불러오는 중" />}
        </View>
      ) : !project ? (
        <View style={styles.center}><ErrorText colors={colors} error="프로젝트를 찾을 수 없습니다. 지워졌을 수 있습니다." /></View>
      ) : (
        // Columns side by side; on a phone they keep a readable width and scroll sideways inside a vertical scroll.
        <ScrollView>
        <ScrollView horizontal={layout.compact} contentContainerStyle={[styles.body, { padding: layout.compact ? 12 : 20 }, !layout.compact && styles.bodyWide]}>
          {COLUMNS.map((col) => {
            const list = column(col.id);
            return (
              <View key={col.id} style={[styles.column, { backgroundColor: colors.surface1, borderColor: colors.border }, layout.compact ? styles.columnCompact : styles.columnWide]}>
                <Text accessibilityRole="header" style={[styles.columnTitle, { color: statusColor(colors, col.id) }]}>
                  {col.label} <Text style={{ color: colors.foregroundMuted }}>{list.length}</Text>
                </Text>
                {list.length === 0 ? (
                  <Text style={[ui.meta, { color: colors.foregroundMuted }]}>{col.id === "done" ? "최근 14일 완료 카드가 없습니다." : "카드가 없습니다."}</Text>
                ) : (
                  <View style={styles.stack}>
                    {list.map((c) => (
                      <ProjectCard key={c.id} card={c} colors={colors} due={dueLabel(c, now)} overdue={isOverdue(c, now)}
                        onPress={() => openScreen({ screenId: "card", params: { id: String(c.id) } })} />
                    ))}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
        </ScrollView>
      )}
    </View>
  );
}

function ProjectCard({ card, colors, due, overdue, onPress }: { card: Card; colors: Colors; due: string; overdue: boolean; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityHint="카드 편집 열기" onPress={onPress}
      style={({ pressed }) => [styles.card, { borderColor: colors.border, borderTopColor: statusColor(colors, card.status), backgroundColor: pressed ? colors.surface2 : colors.surface1 }]}>
      <View style={styles.cardTop}>
        {card.priority === "high" && <Text style={[styles.badge, { color: colors.statusDanger, borderColor: colors.statusDanger }]}>High</Text>}
        {card.hasBody && <Text style={ui.meta}>📝</Text>}
      </View>
      <Text numberOfLines={3} style={[styles.cardTitle, { color: card.priority === "low" ? colors.foregroundMuted : colors.foreground }]}>{card.title}</Text>
      <Text style={[ui.meta, { color: overdue ? colors.statusDanger : colors.foregroundMuted }]}>{due ? `${due}${overdue ? " 지남" : ""}` : "마감 없음"}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  grow: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  body: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  bodyWide: { flexGrow: 1 },
  column: { gap: 10, padding: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  columnWide: { flex: 1, minWidth: 0 },
  columnCompact: { width: 280 },
  stack: { gap: 8 },
  columnTitle: { fontSize: 14, fontWeight: "700" },
  card: { gap: 6, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderTopWidth: 3 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 18 },
  cardTitle: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  badge: { fontSize: 11, paddingHorizontal: 5, borderWidth: 1, borderRadius: 4, overflow: "hidden" },
});
