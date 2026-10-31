import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";

// ── Icon ────────────────────────────────────────────────────────────────────
export type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function Icon({
  name,
  size = 20,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const { t } = useTheme();
  // Lighter default so lists stay calm.
  return <Ionicons name={name} size={size} color={color ?? t.textMuted} />;
}

// ── Brand logo (aurora-gradient tile — pure vector, no asset needed) ───────
export function Logo({ size = 64 }: { size?: number }) {
  const { t } = useTheme();
  return (
    <LinearGradient
      colors={[t.auroraA, t.auroraB, t.auroraC]}
      start={{ x: 0.2, y: 1 }}
      end={{ x: 0.8, y: 0 }}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Ionicons name="flash" size={size * 0.55} color={t.night} />
    </LinearGradient>
  );
}

// ── Screen ──────────────────────────────────────────────────────────────────
export function Screen({
  children,
  scroll = true,
  padded = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const style: StyleProp<ViewStyle> = {
    flexGrow: 1,
    padding: padded ? 16 : 0,
    // Clear the status bar on every screen.
    paddingTop: (padded ? 16 : 0) + insets.top,
    // Clear the floating tab bar so lists/cards never hide behind it.
    paddingBottom: (padded ? 16 : 0) + insets.bottom + 72,
  };
  if (scroll) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={style}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    );
  }
  return <View style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</View>;
}

// ── ScreenHeader ────────────────────────────────────────────────────────────
/**
 * Native-feeling screen title bar. Sits at the top of the scroll content:
 * 22px bold title (optional subtitle) left, optional action right. Right
 * padding clears the floating profile chip so long titles never collide.
 */
export function ScreenHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const { t } = useTheme();
  return (
    <View style={s.headerRow}>
      <View style={{ flexShrink: 1 }}>
        <Text style={[s.headerTitle, { color: t.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[s.headerSub, { color: t.textMuted }]}>{subtitle}</Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

// ── Card ────────────────────────────────────────────────────────────────────
export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const { t } = useTheme();
  const body = (
    <View
      style={[
        s.card,
        { backgroundColor: t.surface, borderColor: t.border },
        style,
      ]}
    >
      {children}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: t.border }}
      style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

// ── Chip ────────────────────────────────────────────────────────────────────
export type ChipTone = "neutral" | "success" | "danger" | "warning" | "info" | "primary";

export function Chip({
  label,
  tone = "neutral",
  icon,
  style,
}: {
  label: string;
  tone?: ChipTone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTheme();
  const bg: Record<ChipTone, string> = {
    neutral: t.surfaceAlt,
    success: t.successSoft,
    danger: t.dangerSoft,
    warning: t.warningSoft,
    info: t.infoSoft,
    primary: t.primarySoft,
  };
  const fg: Record<ChipTone, string> = {
    neutral: t.textMuted,
    success: t.success,
    danger: t.danger,
    warning: t.warning,
    info: t.info,
    primary: t.primary,
  };
  return (
    <View style={[s.chip, { backgroundColor: bg[tone] }, style]}>
      {icon ? <Ionicons name={icon} size={12} color={fg[tone]} /> : null}
      <Text style={[s.chipText, { color: fg[tone] }]}>{label}</Text>
    </View>
  );
}

export function statusTone(status: string): ChipTone {
  switch (status) {
    case "done":
    case "approved":
    case "paid":
    case "operational":
      return "success";
    case "rejected":
    case "failed":
    case "offline":
      return "danger";
    case "in_progress":
    case "processing":
    case "maintenance":
    case "partial":
      return "warning";
    case "pending":
    case "open":
      return "info";
    default:
      return "neutral";
  }
}

export function priorityTone(p: string): ChipTone {
  switch (p) {
    case "urgent":
      return "danger";
    case "high":
      return "warning";
    case "medium":
      return "info";
    default:
      return "neutral";
  }
}

// ── Button ──────────────────────────────────────────────────────────────────
export function Button({
  title,
  onPress,
  variant = "primary",
  disabled,
  loading,
  style,
  small,
  icon,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "danger" | "ghost";
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  icon?: IconName;
}) {
  const { t } = useTheme();
  const bg =
    variant === "primary" ? t.primary
    : variant === "danger" ? t.danger
    : "transparent";
  const fg =
    variant === "primary" ? t.onPrimary
    : variant === "danger" ? t.onDanger
    : variant === "ghost" ? t.textMuted
    : t.primary;
  const borderColor = variant === "ghost" ? "transparent" : t.border;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      style={({ pressed }) => [
        s.button,
        small && s.buttonSmall,
        { backgroundColor: bg, borderColor, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, maxWidth: "100%" }}>
          {icon ? <Ionicons name={icon} size={small ? 15 : 18} color={fg} /> : null}
          <Text style={[s.buttonText, { color: fg }, small && { fontSize: typeScale.sm }]}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

// ── TextField ───────────────────────────────────────────────────────────────
export function TextField({
  label,
  error,
  style,
  icon,
  rightElement,
  ...rest
}: TextInputProps & {
  label?: string;
  error?: string | null;
  icon?: IconName;
  rightElement?: React.ReactNode;
}) {
  const { t } = useTheme();
  return (
    <View style={style as StyleProp<ViewStyle>}>
      {label ? (
        <Text style={[s.fieldLabel, { color: t.textMuted }]}>{label}</Text>
      ) : null}
      <View
        style={[
          s.inputWrap,
          { backgroundColor: t.surfaceAlt, borderColor: t.border },
          error ? { borderColor: t.danger } : null,
        ]}
      >
        {icon ? (
          <View style={s.inputIcon}>
            <Ionicons name={icon} size={17} color={t.textMuted} />
          </View>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={t.textMuted}
          style={[s.input, { color: t.text }, icon ? { flex: 1 } : null]}
          {...rest}
        />
        {rightElement}
      </View>
      {error ? <Text accessibilityRole="alert" style={[s.errorText, { color: t.danger }]}>{error}</Text> : null}
    </View>
  );
}

// ── Stat (dashboard number) ────────────────────────────────────────────────
export function Stat({
  label,
  value,
  icon,
  tone = "primary",
}: {
  label: string;
  value: string;
  icon: IconName;
  tone?: ChipTone;
}) {
  const { t } = useTheme();
  const bg: Record<ChipTone, string> = {
    neutral: t.surfaceAlt,
    success: t.successSoft,
    danger: t.dangerSoft,
    warning: t.warningSoft,
    info: t.infoSoft,
    primary: t.primarySoft,
  };
  const fg: Record<ChipTone, string> = {
    neutral: t.textMuted,
    success: t.success,
    danger: t.danger,
    warning: t.warning,
    info: t.info,
    primary: t.primary,
  };
  return (
    <Card style={s.stat}>
      <View style={[s.statIcon, { backgroundColor: bg[tone] }]}>
        <Ionicons name={icon} size={19} color={fg[tone]} />
      </View>
      <Text style={[s.statValue, { color: t.text }]}>{value}</Text>
      <Text style={[s.statLabel, { color: t.textMuted }]}>{label}</Text>
    </Card>
  );
}

// ── Section header / empty / error / loading ───────────────────────────────
export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  const { t } = useTheme();
  return (
    <View style={s.sectionRow}>
      <Text style={[s.sectionTitle, { color: t.textMuted }]}>{children}</Text>
      {right}
    </View>
  );
}

export function Empty({ text, icon = "document-outline" }: { text: string; icon?: IconName }) {
  const { t } = useTheme();
  return (
    <View style={[s.empty, { borderColor: t.border }]}>
      <Ionicons name={icon} size={34} color={t.textMuted} />
      <Text style={[s.emptyText, { color: t.textMuted }]}>{text}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  const { t } = useTheme();
  return <Text accessibilityRole="alert" style={[s.errorText, { color: t.danger }]}>{children}</Text>;
}

export function Loading({ label }: { label?: string }) {
  const { t } = useTheme();
  return (
    <View style={s.loading}>
      <ActivityIndicator color={t.primary} size="large" />
      {label ? <Text style={[s.loadingText, { color: t.textMuted }]}>{label}</Text> : null}
    </View>
  );
}

// ── Row ────────────────────────────────────────────────────────────────────
export function Row({ label, value, tone }: { label: string; value: string; tone?: ChipTone }) {
  const { t } = useTheme();
  const fg = !tone
    ? t.text
    : ({ neutral: t.textMuted, success: t.success, danger: t.danger, warning: t.warning, info: t.info, primary: t.primary } as const)[tone];
  return (
    <View style={s.rowLine}>
      <Text style={[s.rowLabel, { color: t.textMuted }]}>{label}</Text>
      <Text style={[s.rowValue, { color: fg }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  // Layout-only styles — every color is applied inline from the live palette
  // (useTheme) so a theme switch repaints without remounting.
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
    width: "100%",
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  chipText: { fontSize: typeScale.xs, fontWeight: "700", letterSpacing: 0.3, flexShrink: 1 },
  button: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: 13,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  buttonSmall: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 14 },
  buttonText: { fontSize: typeScale.md, fontWeight: "700", flexShrink: 1, textAlign: "center" },
  fieldLabel: {
    fontSize: typeScale.sm,
    fontWeight: "600",
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radius.md,
  },
  inputIcon: { paddingLeft: 13 },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: typeScale.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  stat: { flex: 1, gap: 4, alignItems: "flex-start" },
  statIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  statValue: { fontSize: 21, fontWeight: "800" },
  statLabel: { fontSize: typeScale.xs, fontWeight: "600" },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: typeScale.xs,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  empty: {
    padding: 32,
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.lg,
    borderStyle: "dashed",
  },
  emptyText: { fontSize: typeScale.sm, textAlign: "center" },
  errorText: { fontSize: typeScale.sm, marginTop: 4 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    // Clears the floating profile chip (38px wide + 16px right margin) even
    // when the right slot holds chip-sized controls (see Tasks header).
    paddingRight: 58,
    marginBottom: 12,
  },
  headerTitle: { fontSize: typeScale.xl, fontWeight: "800", letterSpacing: -0.3 },
  headerSub: { fontSize: typeScale.xs, marginTop: 2 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 40 },
  loadingText: { fontSize: typeScale.sm },
  rowLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
    gap: 12,
  },
  rowLabel: { fontSize: typeScale.sm, flexShrink: 1 },
  rowValue: { fontSize: typeScale.sm, fontWeight: "600", textAlign: "right", flexShrink: 1 },
});
