import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { NowCard } from "../../components/NowCard";
import { TaskItem } from "../../components/TaskItem";
import { ActionSheet, Button, Card, Chip, Empty, Screen, SectionHeader, Toast, type SheetAction } from "../../components/ui";
import { patch, post } from "../../lib/api";
import { askDuet } from "../../lib/duet";
import { fmtMins, greeting } from "../../lib/format";
import { act, useApi } from "../../lib/hooks";
import { success } from "../../lib/haptics";
import { radius, space, useTheme } from "../../lib/theme";
import type { TodayItem, TodayList } from "../../lib/types";

/** Quick things to tell Duet about your day — it re-plans and Life updates. */
const TELL: { label: string; icon: "battery-half-outline" | "medkit-outline" | "flash-outline" | "happy-outline" | "refresh-outline"; text: string }[] = [
  { label: "Low energy", icon: "battery-half-outline", text: "I'm low on energy today — re-plan my day lighter." },
  { label: "Slammed", icon: "flash-outline", text: "Today got unexpectedly busy — keep only what really matters and move the rest." },
  { label: "Sick", icon: "medkit-outline", text: "I'm sick today — keep only true musts and tell me what moved." },
  { label: "Free day", icon: "happy-outline", text: "I've got a free day — plan a fuller day around my projects." },
  { label: "Plans changed", icon: "refresh-outline", text: "My plans changed: " },
];

export default function TodayScreen() {
  const t = useTheme();
  const { data, error, reload } = useApi<TodayList>("/api/today", { refreshMs: 60_000 });
  const [menu, setMenu] = useState<TodayItem | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [reorder, setReorder] = useState(false);
  const [order, setOrder] = useState<string[] | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  const flash = (text: string, undo?: () => void) => setToast({ text, undo });

  const tellDuet = async (text: string) => {
    const r = await askDuet(text);
    flash(r.copied ? "Message copied — paste it in Duet" : "Opening Duet…");
  };

  const done = useCallback(async (i: TodayItem) => {
    if (!i.taskId) return;
    success();
    const r = await act(() => post<{ changeId?: string }>(`/api/tasks/${i.taskId}/done`));
    flash(`Done: ${i.title}`, r.changeId ? () => act(() => post(`/api/changes/${r.changeId}/revert`)) : undefined);
  }, []);

  const defer = useCallback(async (i: TodayItem, until: "tomorrow" | "next-week" = "tomorrow") => {
    if (!i.taskId) return;
    await act(() => post(`/api/tasks/${i.taskId}/defer`, { until }));
    flash(until === "tomorrow" ? "Moved to tomorrow" : "Moved to next week", () => act(() => patch(`/api/tasks/${i.taskId}`, { deferredUntil: null })));
  }, []);

  const progress = async (i: TodayItem, body: { minutesSpent: number; fractionDone?: number }) => {
    await act(() => post(`/api/tasks/${i.taskId}/progress`, body));
    flash("Progress saved");
  };

  const should = useMemo(() => {
    const list = data?.should ?? [];
    return order ? [...list].sort((a, b) => order.indexOf(a.taskId!) - order.indexOf(b.taskId!)) : list;
  }, [data?.should, order]);

  const move = (idx: number, dir: -1 | 1) => {
    const ids = should.map((i) => i.taskId!);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    setOrder(ids);
  };
  const saveOrder = async () => {
    if (order) await act(() => post("/api/tasks/reorder", { ids: order }));
    setOrder(null);
    setReorder(false);
    flash("Order saved — Duet will follow it");
  };

  const actions = (i: TodayItem): SheetAction[] =>
    i.kind !== "task"
      ? [{ label: "Tell Duet about this", icon: "chatbubble-outline", onPress: () => tellDuet(`About "${i.title}": `) }]
      : [
          { label: "Details & steps", icon: "document-text-outline", onPress: () => router.push(`/task/${i.taskId}`) },
          { label: "Done", icon: "checkmark-circle-outline", onPress: () => done(i) },
          { label: "Did some — about half", icon: "pie-chart-outline", onPress: () => progress(i, { minutesSpent: Math.round((i.minutes ?? 60) / 2), fractionDone: 0.5 }) },
          { label: "Did 30 minutes", icon: "time-outline", onPress: () => progress(i, { minutesSpent: 30 }) },
          { label: "Not today", icon: "arrow-forward-circle-outline", onPress: () => defer(i, "tomorrow") },
          { label: "Next week", icon: "calendar-outline", onPress: () => defer(i, "next-week") },
          { label: "Too big — ask Duet to break it down", icon: "git-branch-outline", onPress: () => tellDuet(`Break down "${i.title}" into smaller steps in Life.`) },
          { label: "I'm stuck starting", icon: "help-buoy-outline", onPress: () => tellDuet(`I'm stuck starting "${i.title}" — give me a 10-minute first step in Life.`) },
          { label: "Must do today", icon: "flag-outline", onPress: () => act(() => patch(`/api/tasks/${i.taskId}`, { mustToday: data?.date })).then(() => flash("Marked as a must today")) },
          { label: "Drop it", icon: "trash-outline", destructive: true, onPress: () => act(() => patch(`/api/tasks/${i.taskId}`, { status: "dropped" })).then(() => flash("Dropped", () => act(() => patch(`/api/tasks/${i.taskId}`, { status: "todo" })))) },
        ];

  const dateLabel = new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Screen>
        <View style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: space.md }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.sub, fontSize: 15 }}>{dateLabel}</Text>
            <Text style={{ fontSize: 30, fontWeight: "700", color: t.text, letterSpacing: -0.5 }}>{greeting()}</Text>
          </View>
          {data ? (
            <View style={{ alignItems: "flex-end", paddingTop: 4 }}>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 18 }}>
                {data.stats.doneToday}/{Math.max(data.stats.totalToday, data.stats.doneToday)}
              </Text>
              <Text style={{ color: t.faint, fontSize: 12 }}>done · {fmtMins(data.stats.plannedMinutes)} planned</Text>
            </View>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg, marginBottom: space.lg }} contentContainerStyle={{ gap: 6, paddingHorizontal: space.lg }}>
          {TELL.map((m) => (
            <Chip key={m.label} label={m.label} icon={m.icon} onPress={() => tellDuet(m.text)} />
          ))}
        </ScrollView>

        {error && !data ? (
          <Card>
            <Text style={{ color: t.bad, fontWeight: "600" }}>Can't reach your Life server</Text>
            <Text style={{ color: t.sub, marginTop: 4 }}>{error.message}. Check Settings → Server.</Text>
          </Card>
        ) : null}

        {data?.note ? (
          <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
            <Ionicons name="sparkles" size={16} color={t.accent} style={{ marginTop: 2 }} />
            <Text style={{ color: t.sub, flex: 1, fontSize: 15, lineHeight: 21 }}>{data.note}</Text>
          </View>
        ) : null}

        {data && !data.planned ? (
          <Card style={{ backgroundColor: t.accentSoft, borderColor: t.accentSoft, marginBottom: space.md }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>Duet hasn't planned today yet</Text>
            <Text style={{ color: t.sub, marginTop: 2 }}>Showing what's due soon. Your morning routine plans the day, or ask now.</Text>
            <View style={{ marginTop: space.md, flexDirection: "row" }}>
              <Button label="Ask Duet to plan my day" icon="sparkles-outline" small onPress={() => tellDuet("Plan my day with Life now.")} />
            </View>
          </Card>
        ) : null}

        {data?.now ? (
          <NowCard
            item={data.now}
            onStart={() => (data.now?.taskId ? act(() => patch(`/api/tasks/${data.now!.taskId}`, { status: "doing" })).then(() => flash("Nice. Go.")) : undefined)}
            onDone={() => done(data.now!)}
            onNotNow={() => defer(data.now!)}
            onStuck={() => tellDuet(`I'm stuck starting "${data.now!.title}" — give me a 10-minute first step in Life.`)}
          />
        ) : data ? (
          <Card>
            <Empty icon="leaf-outline" text="Nothing scheduled right now. Pick something below." />
          </Card>
        ) : null}

        {data?.must.length ? (
          <>
            <SectionHeader title="Must do" count={data.must.length} hint="Deadlines and locked plans" />
            {data.must.map((i) => (
              <TaskItem key={i.key} item={i} onDone={() => done(i)} onDefer={() => defer(i)} onMenu={() => setMenu(i)} />
            ))}
          </>
        ) : null}

        <SectionHeader
          title="Should do"
          count={should.length}
          hint={data?.planned ? "Planned by Duet" : "Due soon"}
          right={
            should.length > 1 ? (
              reorder ? (
                <Button label="Save order" small onPress={saveOrder} />
              ) : (
                <Pressable onPress={() => setReorder(true)} hitSlop={8}>
                  <Text style={{ color: t.accent, fontWeight: "600" }}>Reorder</Text>
                </Pressable>
              )
            ) : null
          }
        />
        {should.length ? (
          should.map((i, idx) => <TaskItem key={i.key} item={i} reorder={reorder} onMove={(d) => move(idx, d)} onDone={() => done(i)} onDefer={() => defer(i)} onMenu={() => setMenu(i)} />)
        ) : (
          <Empty icon="sparkles-outline" text={data ? "Nothing else planned today." : "Loading…"} />
        )}

        {data?.could.length ? (
          <>
            <SectionHeader title="Could do" count={data.could.length} hint="Quick wins if you have a gap" />
            {data.could.map((i) => (
              <TaskItem key={i.key} item={i} onDone={() => done(i)} onDefer={() => defer(i)} onMenu={() => setMenu(i)} />
            ))}
          </>
        ) : null}

        {data?.tentative.length ? (
          <>
            <SectionHeader title="Up in the air" count={data.tentative.length} hint="Duet needs your answer" />
            {data.tentative.map((i) => (
              <QuestionCard key={i.key} item={i} onAnswered={() => flash("Thanks — Duet will pick that up")} />
            ))}
          </>
        ) : null}

        {data?.waiting.length ? (
          <>
            <SectionHeader title="Waiting on" count={data.waiting.length} />
            {data.waiting.map((i) => (
              <TaskItem key={i.key} item={i} onDone={() => done(i)} onMenu={() => setMenu(i)} />
            ))}
          </>
        ) : null}

        <View style={{ flexDirection: "row", gap: 8, marginTop: space.xl }}>
          <Button label="Refresh" icon="refresh" kind="ghost" onPress={reload} />
        </View>
      </Screen>

      <AskDuetBar onSent={(copied) => flash(copied ? "Message copied — paste it in Duet" : "Opening Duet…")} />
      <Toast text={toast?.text} onUndo={toast?.undo} onHide={() => setToast(null)} />
      <ActionSheet visible={!!menu} title={menu?.title} actions={menu ? actions(menu) : []} onClose={() => setMenu(null)} />
    </View>
  );
}

/** Bottom bar: type to Duet. Life has no AI of its own — Duet does the thinking and updates Life. */
function AskDuetBar({ onSent }: { onSent: (copied: boolean) => void }) {
  const t = useTheme();
  const [text, setText] = useState("");
  const send = async () => {
    const r = await askDuet(text.trim() || undefined);
    setText("");
    onSent(r.copied);
  };
  return (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
      <View
        style={{
          backgroundColor: t.card,
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          borderWidth: 1,
          borderColor: t.line,
          padding: space.md,
          flexDirection: "row",
          gap: 8,
          alignItems: "center",
          maxWidth: 720,
          width: "100%",
          alignSelf: "center",
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={send}
          placeholder="Tell Duet anything…"
          placeholderTextColor={t.faint}
          returnKeyType="send"
          style={{ flex: 1, backgroundColor: t.cardAlt, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 11, fontSize: 16, color: t.text }}
        />
        <Pressable
          onPress={send}
          accessibilityLabel="Ask Duet"
          style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: t.accent, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}
        >
          <Ionicons name="sparkles" size={16} color="#fff" />
          <Text style={{ color: "#fff", fontWeight: "700" }}>Duet</Text>
        </Pressable>
      </View>
    </View>
  );
}

function QuestionCard({ item, onAnswered }: { item: TodayItem; onAnswered: () => void }) {
  const t = useTheme();
  const [answer, setAnswer] = useState("");
  const submit = async () => {
    if (!answer.trim()) return;
    await act(() => post(`/api/questions/${item.questionId}/answer`, { answer }));
    onAnswered();
  };
  return (
    <View style={{ backgroundColor: t.card, borderRadius: radius.md, borderWidth: 1, borderColor: t.line, padding: space.md + 2, marginBottom: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Ionicons name="help-circle-outline" size={20} color={t.warn} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: "500" }}>{item.title}</Text>
          {item.why ? <Text style={{ color: t.faint, fontSize: 13, marginTop: 2 }}>{item.why}</Text> : null}
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8, marginTop: space.sm }}>
        <TextInput
          value={answer}
          onChangeText={setAnswer}
          placeholder="Answer, or 'not sure yet'"
          placeholderTextColor={t.faint}
          onSubmitEditing={submit}
          style={{ flex: 1, backgroundColor: t.cardAlt, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8, color: t.text, fontSize: 15 }}
        />
        <Button label="Save" small onPress={submit} />
        <Button label="Skip" small kind="ghost" onPress={() => act(() => post(`/api/questions/${item.questionId}/dismiss`))} />
      </View>
    </View>
  );
}
