import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { addCardRpc, dashboardRpc, type Card, type CardLink } from "../shared/dashboard";
import { dueLabel, isOverdue, kstNow, summarize, type KstNow, type Lane } from "../shared/model";
import { openExternal } from "./web";

export const TT_V3_URL = "https://hslees-macbook-pro.tail0e1250.ts.net:8448/";

type Colors = PluginScreenProps["theme"]["colors"];

export function DashboardScreen({ theme, layout, openScreen }: PluginScreenProps) {
  const { colors } = theme;
  const read = useRpc(dashboardRpc);
  const query = useQuery({
    queryKey: ["tt-v3", "dashboard"],
    queryFn: () => read({}),
    refetchInterval: 60_000,
    retry: false,
  });
  const now = kstNow();
  const data = query.data;
  const view = data ? summarize(data.cards, now) : null;
  const projectName = new Map(data?.projects.map((p) => [p.id, p.name]));
  const open = (id: number) => openScreen({ screenId: "card", params: { id: String(id) } });
  const linked = (id: number) => data?.links[String(id)];

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface0 }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.foreground }]}>TT v3</Text>
          <Text style={[styles.meta, { color: colors.foregroundMuted }]}>
            {data ? `${data.readAt.slice(11, 16)}에 읽음 · 1분마다 갱신` : "할 일 현황"}
          </Text>
        </View>
        <Button colors={colors} label={query.isFetching ? "읽는 중…" : "새로고침"} disabled={query.isFetching}
          onPress={() => void query.refetch()} />
        <Button colors={colors} label="프로젝트" onPress={() => openScreen({ screenId: "projects" })} />
        <Button colors={colors} label="TT v3 열기" onPress={() => void openExternal(TT_V3_URL)} />
      </View>

      {!view ? (
        <View style={styles.center}>
          {query.isError ? (
            <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>{query.error.message}</Text>
          ) : (
            <ActivityIndicator color={colors.accent} accessibilityLabel="TT v3 불러오는 중" />
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { padding: layout.compact ? 12 : 20 }]}>
          {query.isError && (
            <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>
              새로 읽지 못해 이전 내용을 보여 줍니다: {query.error.message}
            </Text>
          )}
          <View style={styles.metrics}>
            <Metric colors={colors} label="기한 지남" value={view.counts.overdue} tone={view.counts.overdue ? colors.statusDanger : undefined} />
            <Metric colors={colors} label="오늘 마감" value={view.counts.today} tone={view.counts.today ? colors.statusWarning : undefined} />
            <Metric colors={colors} label="진행 중" value={view.counts.doing} />
            <Metric colors={colors} label="미완료" value={view.counts.open} />
          </View>
          <Text style={[styles.meta, { color: colors.foregroundMuted }]}>
            최근 {data!.doneWindowDays}일 완료 {view.counts.doneRecent}건
          </Text>

          <Section colors={colors} title="지금 볼 것" count={view.focus.length}>
            {view.focus.length === 0 ? (
              <Empty colors={colors} text="기한 지난 카드와 오늘 마감 카드가 없습니다." />
            ) : view.focus.map((c) => (
              <CardRow key={c.id} card={c} now={now} colors={colors} project={projectName.get(c.project_id ?? -1)}
                lane={c.lane === "home" ? "집" : "회사"} link={linked(c.id)} onPress={() => open(c.id)} />
            ))}
          </Section>

          <View style={[styles.lanes, { flexDirection: layout.compact ? "column" : "row" }]}>
            {view.lanes.map((lane) => (
              <View key={lane.id} style={styles.lane}>
                <Section colors={colors} title={lane.label} count={lane.open.length}>
                  <QuickAdd colors={colors} lane={lane.id} label={lane.label} />
                  {lane.open.length === 0 ? (
                    <Empty colors={colors} text="미완료 카드가 없습니다." />
                  ) : lane.open.map((c) => (
                    <CardRow key={c.id} card={c} now={now} colors={colors} project={projectName.get(c.project_id ?? -1)} link={linked(c.id)} onPress={() => open(c.id)} />
                  ))}
                </Section>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function Button({ colors, label, onPress, disabled }: { colors: Colors; label: string; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: pressed ? colors.surface2 : colors.surface1 }]}>
      <Text style={{ color: disabled ? colors.foregroundMuted : colors.foreground }}>{label}</Text>
    </Pressable>
  );
}

function QuickAdd({ colors, lane, label }: { colors: Colors; lane: Lane; label: string }) {
  const add = useRpc(addCardRpc);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const mutation = useMutation({
    mutationFn: (text: string) => add({ lane, title: text }),
    onSuccess: () => {
      setTitle("");
      void queryClient.invalidateQueries({ queryKey: ["tt-v3", "dashboard"] });
    },
  });
  const submit = () => {
    const text = title.trim();
    if (text && !mutation.isPending) mutation.mutate(text);
  };
  return (
    <View style={[styles.quickAdd, { borderColor: colors.border }]}>
      <View style={styles.quickRow}>
        <TextInput
          value={title}
          onChangeText={(text) => { setTitle(text); if (mutation.isError) mutation.reset(); }}
          onSubmitEditing={submit}
          editable={!mutation.isPending}
          maxLength={200}
          placeholder={`${label}에 할 일 추가`}
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel={`${label} 레인에 카드 추가`}
          returnKeyType="done"
          style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface0, borderColor: colors.border }]}
        />
        <Button colors={colors} label={mutation.isPending ? "추가 중…" : "추가"} disabled={!title.trim() || mutation.isPending} onPress={submit} />
      </View>
      {mutation.isError && (
        <Text accessibilityRole="alert" style={[styles.meta, { color: colors.statusDanger }]}>{mutation.error.message}</Text>
      )}
    </View>
  );
}

function Metric({ colors, label, value, tone }: { colors: Colors; label: string; value: number; tone?: string }) {
  return (
    <View accessible accessibilityLabel={`${label} ${value}건`}
      style={[styles.metric, { backgroundColor: colors.surface1, borderColor: colors.border }]}>
      <Text style={[styles.meta, { color: colors.foregroundMuted }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: tone ?? colors.foreground }]}>{value}</Text>
    </View>
  );
}

function Section({ colors, title, count, children }: { colors: Colors; title: string; count: number; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.foreground }]}>
        {title} <Text style={{ color: colors.foregroundMuted }}>{count}</Text>
      </Text>
      <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>{children}</View>
    </View>
  );
}

function Empty({ colors, text }: { colors: Colors; text: string }) {
  return <Text style={[styles.empty, { color: colors.foregroundMuted }]}>{text}</Text>;
}

function CardRow({ card, now, colors, project, lane, link, onPress }: {
  card: Card; now: KstNow; colors: Colors; project?: string; lane?: string; link?: CardLink; onPress(): void;
}) {
  const overdue = isOverdue(card, now);
  const due = dueLabel(card, now);
  return (
    <Pressable accessibilityRole="button" accessibilityHint="카드 편집 열기" onPress={onPress}
      style={({ pressed }) => [styles.card, { borderColor: colors.border, backgroundColor: pressed ? colors.surface2 : "transparent" }]}>
      <View style={styles.cardTop}>
        {card.priority === "high" && (
          <Text style={[styles.badge, { color: colors.statusDanger, borderColor: colors.statusDanger }]}>High</Text>
        )}
        {card.status === "doing" && (
          <Text style={[styles.badge, { color: colors.accent, borderColor: colors.accent }]}>진행 중</Text>
        )}
        <Text numberOfLines={2} style={[styles.cardTitle, { color: card.priority === "low" ? colors.foregroundMuted : colors.foreground }]}>
          {card.title}{card.hasBody ? " 📝" : ""}
        </Text>
      </View>
      {(lane || project || due) && (
        <Text style={[styles.meta, { color: colors.foregroundMuted }]}>
          {[lane, project && `# ${project}`].filter(Boolean).join(" · ")}
          {due ? (
            <Text style={{ color: overdue ? colors.statusDanger : colors.foregroundMuted }}>
              {lane || project ? " · " : ""}{due}{overdue ? " 지남" : ""}
            </Text>
          ) : null}
        </Text>
      )}
      {link && (
        <Text numberOfLines={1} style={[styles.meta, { color: link.workspaceName ? colors.accent : colors.statusDanger }]}>
          🔗 {link.workspaceName ?? "워크스페이스 없음"}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: "600" },
  meta: { fontSize: 12, lineHeight: 17 },
  button: { minHeight: 36, justifyContent: "center", paddingHorizontal: 12, borderRadius: 6 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  body: { gap: 16 },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { flexGrow: 1, flexBasis: 120, gap: 4, padding: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  metricValue: { fontSize: 24, fontWeight: "600" },
  section: { gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: "600" },
  list: { borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  lanes: { gap: 16 },
  lane: { flex: 1, minWidth: 0 },
  quickAdd: { gap: 4, padding: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  quickRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, minHeight: 36, paddingHorizontal: 10, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, fontSize: 14 },
  empty: { padding: 12, fontSize: 13 },
  card: { gap: 4, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardTitle: { flex: 1, fontSize: 14, lineHeight: 20 },
  badge: { fontSize: 11, paddingHorizontal: 5, borderWidth: 1, borderRadius: 4, overflow: "hidden" },
});
