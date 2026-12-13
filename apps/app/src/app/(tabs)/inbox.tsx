import { Ionicons } from "@expo/vector-icons";
import { Linking, Pressable, Text, View } from "react-native";
import { Button, Empty, Screen, SectionHeader, Title } from "../../components/ui";
import { post } from "../../lib/api";
import { askDuet } from "../../lib/duet";
import { fmtDay, fmtTime } from "../../lib/format";
import { act, useApi } from "../../lib/hooks";
import { radius, space, useTheme } from "../../lib/theme";
import type { Change, InboxItem } from "../../lib/types";

/** Team Discord messages about you (via Tamarin) that Duet turns into tasks, plus a history you can undo. */
export default function InboxScreen() {
  const t = useTheme();
  const { data: inbox } = useApi<InboxItem[]>("/api/inbox");
  const { data: changes } = useApi<Change[]>("/api/changes");
  const fresh = (inbox ?? []).filter((i) => i.status === "new");
  const handled = (inbox ?? []).filter((i) => i.status === "handled").slice(0, 10);
  const history = (changes ?? []).filter((c) => c.status === "applied" && ["task", "project", "dayplan"].includes(c.entityType)).slice(0, 30);

  return (
    <Screen>
      <Title sub="Team Discord messages about you, and everything Duet and you changed">Inbox</Title>

      <SectionHeader title="Team Discord" count={fresh.length} hint="Duet turns these into tasks on its next check-in" />
      {fresh.length === 0 ? <Empty icon="chatbubbles-outline" text="Nothing new from the team." /> : null}
      {fresh.map((m) => (
        <View key={m.id} style={{ backgroundColor: t.card, borderRadius: radius.md, borderWidth: 1, borderColor: t.line, padding: space.md, gap: 6, marginBottom: 8 }}>
          <Text style={{ color: t.faint, fontSize: 12 }}>
            {m.from}
            {m.channel ? ` · #${m.channel}` : ""} · {fmtDay(m.at)} {fmtTime(m.at)}
          </Text>
          <Text style={{ color: t.text, fontSize: 15 }}>{m.text}</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Button label="Ask Duet" icon="sparkles-outline" small onPress={() => askDuet(`Look at this team Discord message in my Life inbox and add what I need to do: "${m.text}" — ${m.from}`)} />
            {m.url ? <Button label="Open in Discord" small kind="ghost" onPress={() => Linking.openURL(m.url!)} /> : null}
            <Button label="Nothing to do" small kind="ghost" onPress={() => act(() => post(`/api/inbox/${m.id}/handled`))} />
          </View>
        </View>
      ))}
      {handled.length ? (
        <Text style={{ color: t.faint, fontSize: 13, marginTop: 4 }}>
          Recently handled: {handled.map((h) => `${h.from} (${h.outcome ?? "done"})`).join(", ")}
        </Text>
      ) : null}

      <SectionHeader title="Recent changes" hint="Anything Duet or you changed can be undone" />
      {history.map((c) => {
        const a = (c.after ?? c.before ?? {}) as { title?: string; date?: string };
        return (
          <View key={c.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <Ionicons name={c.actor === "duet" ? "sparkles" : "person-outline"} size={16} color={c.actor === "duet" ? t.accent : t.sub} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 14 }} numberOfLines={1}>
                {c.reason ?? c.op}
                {a.title && !(c.reason ?? "").includes(a.title) ? ` · ${a.title}` : ""}
              </Text>
              <Text style={{ color: t.faint, fontSize: 12 }}>
                {c.actor === "duet" ? "Duet" : c.actor === "you" ? "You" : "Life"} · {fmtDay(c.at)} {fmtTime(c.at)}
              </Text>
            </View>
            <Pressable hitSlop={8} onPress={() => act(() => (c.batchId ? post(`/api/batches/${c.batchId}/revert`) : post(`/api/changes/${c.id}/revert`)))}>
              <Text style={{ color: t.accent, fontWeight: "600" }}>Undo</Text>
            </Pressable>
          </View>
        );
      })}
    </Screen>
  );
}
