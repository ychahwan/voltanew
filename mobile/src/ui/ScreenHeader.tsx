import { StyleSheet, Text, View } from "react-native";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { useAccountMenu } from "@/components/useAccountMenu";
import { PressableScale } from "./PressableScale";
import { useUiTheme, space, type, type UiColors } from "./theme";

interface Props {
  title: string;
  caption?: string;
  /** Renders the avatar + status dot. Defaults to on. */
  avatar?: boolean;
  /** Extra control between the title block and the avatar. */
  right?: React.ReactNode;
}

function initials(name: string | null | undefined): string {
  if (!name) return "•";
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => (part[0] ?? "").toUpperCase())
      .join("") || "•"
  );
}

/** Title (28/800) + optional caption, with the account avatar on the right. */
export function ScreenHeader({ title, caption, avatar = true, right }: Props) {
  const { styles } = useUiTheme(createStyles);
  const { user } = useCurrentUser();
  const { open } = useAccountMenu();

  return (
    <View style={styles.row}>
      <View style={styles.titleBlock}>
        <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        {caption ? (
          <Text style={styles.caption} numberOfLines={1}>
            {caption}
          </Text>
        ) : null}
      </View>
      {right}
      {avatar ? (
        <PressableScale
          onPress={open}
          accessibilityLabel="Account and settings"
          style={styles.avatar}
        >
          <Text style={styles.avatarText}>{initials(user?.name || user?.phone)}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  titleBlock: { flex: 1, minWidth: 0, gap: 2 },
  title: { ...type.screenTitle, color: color.text },
  caption: { ...type.body, color: color.textDim },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    // Neutral surface — the accent is reserved for actions and the active tab.
    backgroundColor: color.inputBg,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 14, fontWeight: "800", color: color.text },
  });
}
