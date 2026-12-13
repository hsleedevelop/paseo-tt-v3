import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

export type Colors = PluginScreenProps["theme"]["colors"];

/** link: accent text without a fill, for secondary actions that should stay light. */
export function Button({ colors, label, onPress, disabled, tone }: {
  colors: Colors; label: string; onPress(): void; disabled?: boolean; tone?: "primary" | "danger" | "link";
}) {
  const filled = tone === "primary" || tone === "danger";
  const background = tone === "primary" ? colors.accent : tone === "danger" ? colors.statusDanger : tone === "link" ? "transparent" : colors.surface1;
  const foreground = filled ? colors.accentForeground : tone === "link" ? colors.accent : colors.foreground;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.button, tone === "link" && ui.linkButton,
        { backgroundColor: pressed && !filled ? colors.surface2 : background, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}>
      <Text style={{ color: foreground, fontSize: tone === "link" ? 13 : 14, fontWeight: filled || tone === "link" ? "600" : "400" }}>{label}</Text>
    </Pressable>
  );
}

/** Status colours from the Paseo theme, so light and dark themes both work. */
export function statusColor(colors: Colors, status: "todo" | "doing" | "done") {
  return status === "doing" ? colors.accent : status === "done" ? colors.statusSuccess : colors.foregroundMuted;
}

/** A row of mutually exclusive chips. */
export function Chips<T extends string>({ colors, value, options, onChange, label, tint }: {
  colors: Colors; value: T; options: { id: T; label: string }[]; onChange(next: T): void; label: string;
  /** Colour for the selected chip, per option; defaults to the accent. */
  tint?: (id: T) => string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={ui.chips}>
      {options.map((o) => {
        const on = o.id === value;
        const color = tint ? tint(o.id) : colors.accent;
        return (
          <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.id)}
            style={[ui.chip, { borderColor: on ? color : colors.border, backgroundColor: on ? colors.surface2 : "transparent" }]}>
            <Text style={{ fontSize: 13, color: on ? color : colors.foregroundMuted, fontWeight: on ? "600" : "400" }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ colors, label, children }: { colors: Colors; label: string; children: ReactNode }) {
  return (
    <View style={ui.field}>
      <Text style={[ui.meta, { color: colors.foregroundMuted }]}>{label}</Text>
      {children}
    </View>
  );
}

export function Input({ colors, style, ...props }: TextInputProps & { colors: Colors }) {
  return (
    <TextInput placeholderTextColor={colors.foregroundMuted} {...props}
      style={[ui.input, { color: colors.foreground, backgroundColor: colors.surface0, borderColor: colors.border }, style]} />
  );
}

export function ErrorText({ colors, error }: { colors: Colors; error: unknown }) {
  if (!error) return null;
  return (
    <Text accessibilityRole="alert" style={[ui.meta, { color: colors.statusDanger }]}>
      {error instanceof Error ? error.message : String(error)}
    </Text>
  );
}

/** Deletes on the second press; React Native Web has no confirm dialog. */
export function ConfirmButton({ colors, label, confirmLabel, onConfirm, disabled }: {
  colors: Colors; label: string; confirmLabel: string; onConfirm(): void; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  return armed ? (
    <View style={ui.row}>
      <Button colors={colors} tone="danger" label={confirmLabel} disabled={disabled} onPress={() => { setArmed(false); onConfirm(); }} />
      <Button colors={colors} label="취소" onPress={() => setArmed(false)} />
    </View>
  ) : (
    <View style={ui.row}>
      <Button colors={colors} label={label} disabled={disabled} onPress={() => setArmed(true)} />
    </View>
  );
}

export const ui = StyleSheet.create({
  button: { minHeight: 36, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderRadius: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { minHeight: 30, justifyContent: "center", paddingHorizontal: 12, borderRadius: 15, borderWidth: 1 },
  linkButton: { minHeight: 30, paddingHorizontal: 8 },
  field: { gap: 6 },
  meta: { fontSize: 12, lineHeight: 17 },
  input: { minHeight: 36, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, fontSize: 14 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: "600" },
});
