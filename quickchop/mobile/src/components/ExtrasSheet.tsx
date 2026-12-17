import React, { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, Image, StyleSheet, Modal, ScrollView, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { MenuApi } from "@/api/endpoints";
import { MenuItem } from "@/api/types";
import { categoryOf, drinkTypeOf, foodEmoji, isDrink } from "@/lib/menu";
import { resolveImageUrl } from "@/lib/config";
import { useCart } from "@/store/cart";
import { useConfig } from "@/store/config";
import { colors, radii, money } from "@/theme/glass";

type TabKey = "drinks" | "chicken" | "salad" | "rice";

type ExtraKind = "drinks" | "chicken" | "salad" | "rice";

/**
 * The extras worth offering for this cart. Each kind is skipped when the customer's main
 * picks already include it — buying chicken offers salad, drinks and rice; buying rice
 * offers chicken, salad and drinks; and so on. Drinks/chicken/rice come from the admin's
 * menu at menu prices; salad is the extra-salad price from Settings.
 */
export function useAvailableExtras() {
  const { data: menu } = useQuery({ queryKey: ["menu"], queryFn: MenuApi.list });
  const saladPrice = useConfig((s) => s.config.extraSaladPrice ?? 0);
  const lines = useCart((s) => s.lines);
  const mainKinds = useMemo(
    () => new Set(lines.filter((l) => !l.extra).map((l) => categoryOf(l.item))),
    [lines]
  );
  return useMemo(() => {
    const avail = (menu ?? []).filter((m) => m.available);
    const skip = (k: ExtraKind) => mainKinds.has(k);
    const drinks = skip("drinks") ? [] : avail.filter(isDrink);
    // Local drinks first — they're the house speciality.
    drinks.sort((a, b) => (drinkTypeOf(a) === drinkTypeOf(b) ? 0 : drinkTypeOf(a) === "local" ? -1 : 1));
    const chicken = skip("chicken") ? [] : avail.filter((m) => categoryOf(m) === "chicken");
    const rice = skip("rice") ? [] : avail.filter((m) => categoryOf(m) === "rice");
    const salad = !skip("salad") && saladPrice > 0;
    const tabs: { key: TabKey; label: string; emoji: string; count: number }[] = [];
    if (chicken.length) tabs.push({ key: "chicken", label: "Extra chicken", emoji: "🍗", count: chicken.length });
    if (salad) tabs.push({ key: "salad", label: "Extra salad", emoji: "🥗", count: 1 });
    if (drinks.length) tabs.push({ key: "drinks", label: "Drinks", emoji: "🥤", count: drinks.length });
    if (rice.length) tabs.push({ key: "rice", label: "Rice", emoji: "🍚", count: rice.length });
    return { drinks, chicken, rice, saladPrice, tabs };
  }, [menu, saladPrice, mainKinds]);
}

/**
 * "Make it a meal" bottom sheet: drinks, extra chicken and extra salad in one place.
 * Everything is optional — tap the backdrop, ✕ or "No thanks" to close without choosing.
 */
export function ExtrasSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { drinks, chicken, rice, saladPrice, tabs } = useAvailableExtras();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const [tab, setTab] = useState<TabKey | null>(null);

  const lines = useCart((s) => s.lines);
  const add = useCart((s) => s.add);
  const updateQty = useCart((s) => s.updateQty);
  const salad = useCart((s) => s.extraSalad);
  const setSalad = useCart((s) => s.setExtraSalad);

  // Snapshot of extras when the sheet opened, so the footer shows what was added in it.
  const [baseline, setBaseline] = useState(0);
  const extrasIds = useMemo(() => new Set([...drinks, ...chicken, ...rice].map((m) => m.id)), [drinks, chicken, rice]);
  const extrasTotal =
    lines.filter((l) => extrasIds.has(l.item.id)).reduce((s, l) => s + l.item.price * l.quantity, 0) + salad * saladPrice;

  useEffect(() => {
    if (visible) {
      setBaseline(extrasTotal);
      if (!tab || !tabs.some((t) => t.key === tab)) setTab(tabs[0]?.key ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const added = Math.max(0, extrasTotal - baseline);
  const qtyOf = (m: MenuItem) => lines.find((l) => l.item.id === m.id)?.quantity ?? 0;
  const items = tab === "drinks" ? drinks : tab === "chicken" ? chicken : tab === "rice" ? rice : [];
  // Two columns on phones, three on wide screens/tablets.
  const cols = width >= 700 ? 3 : 2;
  const cardW = (Math.min(width, 900) - 40 - 12 * (cols - 1)) / cols;

  return (
    <Modal visible={visible && tabs.length > 0} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdropWrap}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close extras" />
        <View style={[styles.sheet, { maxHeight: height * 0.86, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.grabber} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Make it a meal 🍽️</Text>
              <Text style={styles.subtitle}>Goes well with your order — all optional.</Text>
            </View>
            <Pressable onPress={onClose} style={styles.close} hitSlop={10} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          {tabs.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {tabs.map((t) => {
                const active = t.key === tab;
                return (
                  <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, active && styles.tabActive]}>
                    <Text style={styles.tabEmoji}>{t.emoji}</Text>
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {tab === "salad" ? (
              <View style={styles.saladCard}>
                <View style={styles.saladArt}><Text style={{ fontSize: 56 }}>🥗</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.saladName}>Extra salad</Text>
                  <Text style={styles.saladDesc}>A fresh side portion with your meal.</Text>
                  <View style={styles.cardFoot}>
                    <Text style={styles.price}>{money(saladPrice)}</Text>
                    <Stepper qty={salad} onChange={setSalad} label="extra salad" />
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.grid}>
                {items.map((m) => {
                  const qty = qtyOf(m);
                  return (
                    <View key={m.id} style={[styles.card, { width: cardW }, qty > 0 && styles.cardOn]}>
                      <View style={styles.thumb}>
                        {m.photoUrl ? (
                          <Image source={{ uri: resolveImageUrl(m.photoUrl) }} style={styles.img} />
                        ) : (
                          <Text style={{ fontSize: 40 }}>{foodEmoji(m.name)}</Text>
                        )}
                        {tab === "drinks" && (
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>{drinkTypeOf(m) === "local" ? "Local" : "Soft"}</Text>
                          </View>
                        )}
                        {qty > 0 && (
                          <View style={styles.check}><Ionicons name="checkmark" size={14} color={colors.textOnBrand} /></View>
                        )}
                      </View>
                      <Text style={styles.name} numberOfLines={2}>{m.name}</Text>
                      <View style={styles.cardFoot}>
                        <Text style={styles.price}>{money(m.price)}</Text>
                        <Stepper
                          qty={qty}
                          onChange={(n) => (qty === 0 ? add(m, n, undefined, { extra: true }) : updateQty(m.id, n))}
                          label={m.name}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable onPress={onClose} style={[styles.done, added === 0 && styles.skip]}>
              <Text style={[styles.doneText, added === 0 && styles.skipText]}>
                {added > 0 ? `Done · +${money(added)}` : "No thanks"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Compact add → −/qty/+ control. */
function Stepper({ qty, onChange, label }: { qty: number; onChange: (n: number) => void; label: string }) {
  if (qty === 0) {
    return (
      <Pressable onPress={() => onChange(1)} style={styles.addBtn} hitSlop={8} accessibilityLabel={`Add ${label}`}>
        <Ionicons name="add" size={20} color={colors.textOnBrand} />
      </Pressable>
    );
  }
  return (
    <View style={styles.stepper}>
      <Pressable onPress={() => onChange(qty - 1)} style={styles.stepBtn} hitSlop={6} accessibilityLabel={`Remove one ${label}`}>
        <Ionicons name={qty === 1 ? "trash-outline" : "remove"} size={15} color={colors.textPrimary} />
      </Pressable>
      <Text style={styles.stepQty}>{qty}</Text>
      <Pressable onPress={() => onChange(qty + 1)} style={[styles.stepBtn, styles.stepPlus]} hitSlop={6} accessibilityLabel={`Add one ${label}`}>
        <Ionicons name="add" size={15} color={colors.textOnBrand} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  backdropWrap: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(11,11,15,0.45)" },
  sheet: {
    backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    width: "100%", maxWidth: 900, alignSelf: "center",
    shadowColor: "#0B0B0F", shadowOffset: { width: 0, height: -8 }, shadowOpacity: 0.12, shadowRadius: 20, elevation: 16,
  },
  grabber: { width: 44, height: 5, borderRadius: 3, backgroundColor: "#D5D7DD", alignSelf: "center", marginTop: 10 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  title: { fontSize: 22, fontWeight: "900", color: colors.textPrimary },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: 3, fontWeight: "600" },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },

  tabs: { gap: 8, paddingHorizontal: 20, paddingVertical: 12 },
  tab: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline,
  },
  tabActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  tabEmoji: { fontSize: 15 },
  tabText: { fontSize: 14, fontWeight: "800", color: colors.textSecondary },
  tabTextActive: { color: colors.textOnBrand },

  body: { paddingHorizontal: 20, paddingBottom: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  card: {
    backgroundColor: colors.surface, borderRadius: radii.lg, padding: 10, borderWidth: 1.5, borderColor: "transparent",
    shadowColor: "#0B0B0F", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.05, shadowRadius: 12, elevation: 2,
  },
  cardOn: { borderColor: colors.brand },
  thumb: { height: 110, borderRadius: radii.md, backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  badge: { position: "absolute", top: 8, left: 8, backgroundColor: "rgba(255,255,255,0.92)", paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.pill },
  badgeText: { fontSize: 11, fontWeight: "800", color: colors.textSecondary },
  check: { position: "absolute", top: 8, right: 8, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  name: { marginTop: 10, fontSize: 14, fontWeight: "800", color: colors.textPrimary, minHeight: 36 },
  cardFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  price: { fontSize: 14, fontWeight: "900", color: colors.brand },

  addBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  stepper: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: radii.pill, padding: 3 },
  stepBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  stepPlus: { backgroundColor: colors.brand },
  stepQty: { minWidth: 24, textAlign: "center", fontWeight: "900", color: colors.textPrimary },

  saladCard: { flexDirection: "row", gap: 14, backgroundColor: colors.surface, borderRadius: radii.lg, padding: 14, alignItems: "center" },
  saladArt: { width: 96, height: 96, borderRadius: radii.md, backgroundColor: "#E8F6EC", alignItems: "center", justifyContent: "center" },
  saladName: { fontSize: 17, fontWeight: "900", color: colors.textPrimary },
  saladDesc: { fontSize: 13, color: colors.textMuted, marginTop: 3 },

  footer: { paddingHorizontal: 20, paddingTop: 10 },
  done: { backgroundColor: colors.brand, borderRadius: radii.pill, paddingVertical: 16, alignItems: "center" },
  doneText: { color: colors.textOnBrand, fontSize: 16, fontWeight: "900" },
  skip: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline },
  skipText: { color: colors.textPrimary },
});
