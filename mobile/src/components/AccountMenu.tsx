import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useAuthActions } from "@convex-dev/auth/react";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { roleLabel } from "@/lib/roles";
import { signOutAndReset } from "@/lib/session";

/**
 * Account menu, lifted out of the tab layout so any screen (the Home hero
 * avatar) can open it without duplicating the sheet.
 */

interface AccountMenuValue {
  open: () => void;
  close: () => void;
}

const AccountMenuContext = createContext<AccountMenuValue>({
  open: () => {},
  close: () => {},
});

export function useAccountMenu(): AccountMenuValue {
  return useContext(AccountMenuContext);
}

export function AccountMenuProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo<AccountMenuValue>(
    () => ({ open: () => setOpen(true), close: () => setOpen(false) }),
    [],
  );

  return (
    <AccountMenuContext.Provider value={value}>
      {children}
      <AccountSheet visible={open} onClose={() => setOpen(false)} />
    </AccountMenuContext.Provider>
  );
}

function initials(name: string | null | undefined): string {
  if (!name) return "•";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => (part[0] ?? "").toUpperCase()).join("") || "•";
}

/** Floating avatar chip used on every screen except Home (which has its own). */
export function AccountChip({ top }: { top: number }) {
  const { t } = useTheme();
  const { user } = useCurrentUser();
  const { open } = useAccountMenu();

  return (
    <Pressable
      style={[s.chip, { top }]}
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel="Account and settings"
      hitSlop={8}
    >
      <LinearGradient
        colors={[t.auroraA, t.auroraB]}
        start={{ x: 0, y: 1 }}
        end={{ x: 1, y: 0 }}
        style={s.chipGrad}
      >
        <Text style={[s.chipText, { color: t.onPrimary }]}>{initials(user?.name || user?.phone)}</Text>
      </LinearGradient>
    </Pressable>
  );
}

function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { signOut } = useAuthActions();
  const { t } = useTheme();
  const { user } = useCurrentUser();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[s.backdrop, { backgroundColor: t.modalBackdrop }]} onPress={onClose}>
        <View style={[s.sheet, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={[s.sheetName, { color: t.text }]}>{user?.name || "Unnamed"}</Text>
          <Text style={[s.sheetRole, { color: t.primary }]}>{roleLabel(user?.role)}</Text>
          <Text style={[s.sheetPhone, { color: t.textMuted }]}>{user?.phone ?? ""}</Text>
          <ThemePicker />
          <Pressable
            style={[s.signOut, { borderColor: t.danger }]}
            onPress={() => {
              onClose();
              void signOutAndReset(signOut);
            }}
          >
            <Text style={[s.signOutText, { color: t.danger }]}>Sign out</Text>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

function ThemePicker() {
  const { mode, setMode, t } = useTheme();
  const options: { key: "dark" | "light"; label: string; icon: "moon" | "sunny" }[] = [
    { key: "dark", label: "Dark", icon: "moon" },
    { key: "light", label: "Light", icon: "sunny" },
  ];
  return (
    <View style={[picker.wrap, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
      <Text style={[picker.title, { color: t.textMuted }]}>Theme</Text>
      <View style={picker.row}>
        {options.map((option) => {
          const active = mode === option.key;
          return (
            <Pressable
              key={option.key}
              onPress={() => setMode(option.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                picker.opt,
                active && { backgroundColor: t.primary, borderColor: t.primary },
                !active && { borderColor: t.border },
              ]}
            >
              <Ionicons name={option.icon} size={15} color={active ? t.onPrimary : t.textMuted} />
              <Text style={[picker.optText, { color: active ? t.onPrimary : t.textMuted }]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  chip: {
    position: "absolute",
    right: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  chipGrad: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontWeight: "800", fontSize: 13 },
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  sheet: { width: "100%", borderRadius: 20, padding: 22, gap: 6, borderWidth: 1 },
  sheetName: { fontSize: typeScale.xl, fontWeight: "800" },
  sheetRole: { fontSize: typeScale.sm, fontWeight: "700" },
  sheetPhone: { fontSize: typeScale.sm, marginBottom: 4 },
  signOut: {
    marginTop: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  signOutText: { fontWeight: "700", fontSize: typeScale.md },
});

const picker = StyleSheet.create({
  wrap: { marginTop: 10, borderRadius: 12, borderWidth: 1, padding: 10, gap: 8 },
  title: {
    fontSize: typeScale.xs,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  row: { flexDirection: "row", gap: 8 },
  opt: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
  },
  optText: { fontSize: typeScale.sm, fontWeight: "700" },
});
