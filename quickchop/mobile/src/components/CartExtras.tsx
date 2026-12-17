import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCart, PREF_OPTIONS } from "@/store/cart";
import { colors, radii, money } from "@/theme/glass";
import { useAvailableExtras } from "./ExtrasSheet";

/**
 * Everything under the cart lines: drinks, extra chicken, extra salad and the
 * yes/no preferences (hot sauce, shito, cutlery).
 *
 * Drinks and extra chicken are the admin's own menu items, so their prices are the ones
 * on the Home screen. Extra salad is priced by the admin in Settings (0 hides it).
 */
export function CartExtras({ onOpenExtras }: { onOpenExtras: () => void }) {
  return (
    <View>
      <ExtrasButton onPress={onOpenExtras} />
      <Preferences />
    </View>
  );
}

/** Reopens the extras sheet and summarises what was picked. */
function ExtrasButton({ onPress }: { onPress: () => void }) {
  const { saladPrice, tabs } = useAvailableExtras();
  const lines = useCart((s) => s.lines);
  const salad = useCart((s) => s.extraSalad);
  if (tabs.length === 0) return null;
  const extras = lines.filter((l) => l.extra);
  const picked = extras.reduce((n, l) => n + l.quantity, 0) + salad;
  const total = extras.reduce((n, l) => n + l.item.price * l.quantity, 0) + salad * saladPrice;
  return (
    <Pressable onPress={onPress} style={styles.extrasBtn} accessibilityRole="button">
      <View style={styles.extrasIcon}><Text style={{ fontSize: 22 }}>{tabs.map((t) => t.emoji).slice(0, 2).join("")}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.extrasTitle}>{picked > 0 ? `${picked} extra${picked > 1 ? "s" : ""} added` : "Add extras to your order"}</Text>
        <Text style={styles.extrasSub} numberOfLines={1}>
          {picked > 0 ? `${money(total)} · tap to change` : tabs.map((t) => t.label).join(" · ")}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.brand} />
    </Pressable>
  );
}

function Preferences() {
  const prefs = useCart((s) => s.prefs);
  const setPref = useCart((s) => s.setPref);
  return (
    <View style={styles.section}>
      <Text style={styles.title}>Your preferences</Text>
      {PREF_OPTIONS.map((o) => (
        <View key={o.key} style={styles.prefRow}>
          <Text style={styles.prefLabel}>{o.emoji}  {o.label}</Text>
          <View style={styles.choices}>
            {[true, false].map((v) => {
              const active = prefs[o.key] === v;
              return (
                <Pressable
                  key={String(v)}
                  onPress={() => setPref(o.key, v)}
                  style={[styles.choice, active && styles.choiceActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  {active && <Ionicons name="checkmark" size={14} color={colors.textOnBrand} />}
                  <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{v ? o.yes : o.no}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 22 },
  extrasBtn: {
    flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, padding: 14, borderRadius: radii.lg,
    backgroundColor: colors.brandSoft, borderWidth: 1, borderColor: "#FBD5BD",
  },
  extrasIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  extrasTitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  extrasSub: { fontSize: 13, color: colors.textSecondary, marginTop: 2, fontWeight: "600" },
  title: { fontSize: 17, fontWeight: "900", color: colors.textPrimary, marginBottom: 10 },
  prefRow: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: 12, marginBottom: 10 },
  prefLabel: { fontSize: 15, fontWeight: "800", color: colors.textPrimary, marginBottom: 10 },
  choices: { flexDirection: "row", gap: 8 },
  choice: {
    flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center",
    paddingVertical: 10, borderRadius: radii.pill, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.hairline,
  },
  choiceActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  choiceText: { fontSize: 13, fontWeight: "800", color: colors.textSecondary },
  choiceTextActive: { color: colors.textOnBrand },
});
