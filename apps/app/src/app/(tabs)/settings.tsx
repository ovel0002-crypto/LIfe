import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Button, Card, Chip, Screen, SectionHeader, Title } from "../../components/ui";
import { getToken, patch, setToken } from "../../lib/api";
import { askDuet } from "../../lib/duet";
import { fmtDay, fmtTime } from "../../lib/format";
import { act, invalidateAll, useApi } from "../../lib/hooks";
import { radius, space, useTheme } from "../../lib/theme";
import type { Profile } from "../../lib/types";

interface DuetInfo {
  connectorUrl: string;
  headerName: string;
  headerValueHint: string;
  tokenConfigured: boolean;
  lastSeen: string | null;
  tamarin: { configured: boolean; webhookUrl: string };
}

function Field({ label, value, onChange, placeholder, secure, multiline }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; secure?: boolean; multiline?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={t.faint}
        secureTextEntry={secure}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
        style={{ backgroundColor: t.cardAlt, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, color: t.text, fontSize: 15, minHeight: multiline ? 90 : undefined, textAlignVertical: multiline ? "top" : "auto" }}
      />
    </View>
  );
}

function CopyRow({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Text selectable style={{ flex: 1, color: t.text, backgroundColor: t.cardAlt, borderRadius: radius.sm, padding: 10, fontSize: 14 }}>
          {value}
        </Text>
        <Button label="Copy" small kind="secondary" onPress={() => Clipboard.setStringAsync(value).then(onCopied)} />
      </View>
    </View>
  );
}

const HOURS = ["06:00", "07:00", "08:00", "09:00", "10:00"];
const ENDS = ["20:00", "21:00", "22:00", "23:00"];

export default function SettingsScreen() {
  const t = useTheme();
  const { data: duet } = useApi<DuetInfo>("/api/duet");
  const { data: profile } = useApi<Profile>("/api/profile");
  const [token, setTok] = useState(getToken() ?? "");
  const [about, setAbout] = useState("");
  const [discord, setDiscord] = useState({ userId: "", names: "", channels: "" });
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setAbout(profile.about);
    setDiscord({ userId: profile.discord?.userId ?? "", names: (profile.discord?.names ?? []).join(", "), channels: (profile.discord?.channels ?? []).join(", ") });
  }, [profile]);

  const say = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 4000);
  };
  const set = (p: Partial<Profile>) => act(() => patch("/api/profile", p));
  const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  return (
    <Screen>
      <Title>Settings</Title>
      {msg ? (
        <Card style={{ backgroundColor: t.accentSoft, borderColor: t.accentSoft, marginBottom: space.md }}>
          <Text style={{ color: t.text }}>{msg}</Text>
        </Card>
      ) : null}

      <SectionHeader title="Claude Duet" hint="Duet reads and writes your list through the Life connector" />
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Ionicons name={duet?.lastSeen ? "checkmark-circle" : "ellipse-outline"} size={20} color={duet?.lastSeen ? t.good : t.faint} />
          <Text style={{ color: t.text, flex: 1 }}>
            {duet?.lastSeen ? `Connected — last used ${fmtDay(duet.lastSeen)} ${fmtTime(duet.lastSeen)}` : "Not connected to Duet yet"}
          </Text>
        </View>
        {duet ? (
          <>
            <CopyRow label="Connector URL" value={duet.connectorUrl} onCopied={() => say("Copied")} />
            <Text style={{ color: t.sub, fontSize: 13 }}>
              In Duet or claude.ai: Settings → Connectors → Add custom connector. Paste the URL, then under Request headers add {duet.headerName}: {duet.headerValueHint}.
            </Text>
          </>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button label="Open Duet" icon="sparkles-outline" small onPress={() => askDuet()} />
          <Button label="Tune Life" small kind="secondary" onPress={() => askDuet("Tune Life: check what's changed in my routine and projects, and update my Life profile and projects.")} />
        </View>
      </Card>

      <SectionHeader title="About me" hint="Duet keeps this up to date; you can edit it any time" />
      {profile ? (
        <Card style={{ gap: space.md }}>
          <Field label="About me" value={about} onChange={setAbout} multiline placeholder="Work, units, routines, people…" />
          <View style={{ flexDirection: "row" }}>
            <Button label="Save" small onPress={() => set({ about }).then(() => say("Saved"))} />
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>My day starts</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {HOURS.map((h) => <Chip key={h} label={h} active={profile.dayStart === h} onPress={() => set({ dayStart: h })} />)}
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>…and ends</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {ENDS.map((h) => <Chip key={h} label={h} active={profile.dayEnd === h} onPress={() => set({ dayEnd: h })} />)}
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>I think best in the</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {(["morning", "afternoon", "evening"] as const).map((k) => <Chip key={k} label={k} active={profile.bestFocus === k} onPress={() => set({ bestFocus: k })} />)}
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>How full to plan my free time</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {[0.5, 0.65, 0.8].map((r) => (
              <Chip key={r} label={r === 0.5 ? "Light" : r === 0.65 ? "Balanced" : "Packed"} active={profile.capacityRatio === r} onPress={() => set({ capacityRatio: r })} />
            ))}
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>Check-ins</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {(["gentle", "direct", "quiet"] as const).map((k) => <Chip key={k} label={k === "quiet" ? "off" : k} active={profile.checkinStyle === k} onPress={() => set({ checkinStyle: k })} />)}
          </View>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>Emails Duet should act on</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                ["payments", "Bills & payments"],
                ["calendar", "Bookings"],
                ["personal", "Personal"],
                ["uni", "Uni"],
                ["asks", "Asks"],
              ] as const
            ).map(([k, l]) => (
              <Chip key={k} label={l} active={profile.emailImportance[k]} onPress={() => set({ emailImportance: { ...profile.emailImportance, [k]: !profile.emailImportance[k] } })} />
            ))}
          </View>
        </Card>
      ) : null}

      <SectionHeader title="Team Discord (Tamarin)" hint="Messages about you go to your Inbox for Duet" />
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Ionicons name={duet?.tamarin.configured ? "checkmark-circle" : "ellipse-outline"} size={20} color={duet?.tamarin.configured ? t.good : t.faint} />
          <Text style={{ color: t.text, flex: 1 }}>{duet?.tamarin.configured ? "Webhook secret set" : "Needs TAMARIN_WEBHOOK_SECRET on the server"}</Text>
        </View>
        {duet ? <CopyRow label="Webhook URL for Tamarin's dashboard (Webhooks → Outgoing)" value={duet.tamarin.webhookUrl} onCopied={() => say("Copied")} /> : null}
        <Field label="Your Discord user ID" value={discord.userId} onChange={(v) => setDiscord({ ...discord, userId: v })} />
        <Field label="Names people call you" value={discord.names} onChange={(v) => setDiscord({ ...discord, names: v })} placeholder="Oscar, Oz" />
        <Field label="Only these channel IDs (optional)" value={discord.channels} onChange={(v) => setDiscord({ ...discord, channels: v })} />
        <View style={{ flexDirection: "row" }}>
          <Button label="Save" small onPress={() => set({ discord: { userId: discord.userId.trim(), names: split(discord.names), channels: split(discord.channels) } }).then(() => say("Saved"))} />
        </View>
      </Card>

      <SectionHeader title="Server" />
      <Card style={{ gap: space.md }}>
        <Field label="Access token (this device)" value={token} onChange={setTok} secure placeholder="LIFE_API_TOKEN from your server" />
        <View style={{ flexDirection: "row" }}>
          <Button
            label="Save"
            small
            onPress={() => {
              setToken(token);
              invalidateAll();
              say("Saved");
            }}
          />
        </View>
      </Card>
    </Screen>
  );
}
