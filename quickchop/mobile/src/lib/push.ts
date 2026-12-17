import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CustomerApi } from "@/api/endpoints";

/**
 * Push notifications for the customer app.
 *
 * Delivery paths (the backend picks by token shape):
 *  - Android: native Firebase token → the backend sends through Firebase directly.
 *  - iPhone:  ExponentPushToken[...] → the backend sends through Expo, which forwards
 *             to Apple. Needs the app signed with a paid Apple team (push entitlement).
 */

/** Must match NotificationService.ANDROID_CHANNEL on the backend. */
export const ORDERS_CHANNEL = "orders";
const STORED_TOKEN = "qooka.pushToken";

// Foreground: show the banner, keep it in the notification centre, play the sound.
// Without this, a notification that arrives while the app is open is silently dropped.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Android shows a notification only through a channel, and the channel's importance
 * decides whether it pops up as a heads-up banner. Created at launch (not only after
 * sign-in) so a push arriving before the next sign-in still uses it.
 */
export async function ensureAndroidChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ORDERS_CHANNEL, {
    name: "Orders & deliveries",
    description: "Order confirmations, status updates and rider arrival",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
    vibrationPattern: [0, 250, 150, 250],
    lightColor: "#FF7A18",
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
  });
}

function projectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId
  );
}

/** The token this platform's delivery path needs. */
async function currentToken(): Promise<string> {
  if (Platform.OS === "android") {
    return String((await Notifications.getDevicePushTokenAsync()).data);
  }
  return (await Notifications.getExpoPushTokenAsync({ projectId: projectId() })).data;
}

/**
 * Asks permission (once — later calls just read it), gets the token and registers it
 * for the signed-in customer. Returns why it could not, for logging.
 */
export async function registerForPush(): Promise<"ok" | "denied" | "failed"> {
  try {
    await ensureAndroidChannel();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") {
      ({ status } = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: true },
      }));
    }
    if (status !== "granted") return "denied";
    const token = await currentToken();
    await CustomerApi.registerPushToken(token, Platform.OS);
    await AsyncStorage.setItem(STORED_TOKEN, token);
    return "ok";
  } catch (e) {
    console.warn("[push] registration failed:", (e as Error)?.message ?? e);
    return "failed";
  }
}

/** Sign-out: this phone stops receiving the account's notifications. Best-effort. */
export async function unregisterPush() {
  try {
    const token = await AsyncStorage.getItem(STORED_TOKEN);
    if (token) await CustomerApi.removePushToken(token);
  } catch {
    // Signed out regardless; the backend also drops tokens the push services reject.
  } finally {
    await AsyncStorage.removeItem(STORED_TOKEN).catch(() => {});
  }
}

/** What a notification's data says to open. */
export type PushTarget =
  | { screen: "OrderTracking"; orderId: string }
  | { screen: "Notifications" }
  | { screen: "HelpSupport" };

export function targetOf(data: Record<string, unknown> | undefined | null): PushTarget | null {
  if (!data) return null;
  const type = typeof data.type === "string" ? data.type : "";
  const orderId = typeof data.orderId === "string" ? data.orderId : "";
  if (orderId) return { screen: "OrderTracking", orderId };
  if (type === "support") return { screen: "HelpSupport" };
  if (type === "broadcast") return { screen: "Notifications" };
  return null;
}
