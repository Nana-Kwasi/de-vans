import { useEffect, useRef } from "react";
import * as Notifications from "expo-notifications";
import { NavigationContainerRefWithCurrent } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { RootStackParamList } from "@/navigation/types";
import { useAuth } from "@/store/auth";
import { ensureAndroidChannel, registerForPush, targetOf, PushTarget } from "@/lib/push";

/**
 * Everything push, mounted once at the app root:
 *  1. registers this phone whenever a customer is signed in (and again if the OS
 *     rotates the token);
 *  2. refreshes order data the moment an update arrives, so an open screen matches the
 *     banner that just appeared;
 *  3. opens the right screen when a notification is tapped — whether the app was
 *     open, in the background, or not running at all.
 */
export function usePushNotifications(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>,
  navigationReady: boolean
) {
  const session = useAuth((s) => s.session);
  const initializing = useAuth((s) => s.initializing);
  const queryClient = useQueryClient();
  const userId = session?.user?.id;

  // 1. Registration.
  useEffect(() => {
    ensureAndroidChannel().catch(() => {});
  }, []);

  useEffect(() => {
    if (!userId) return;
    registerForPush();
    const sub = Notifications.addPushTokenListener(() => {
      registerForPush();
    });
    return () => sub.remove();
  }, [userId]);

  // 2. Fresh data when a notification arrives (in any app state that runs JS).
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const data = n.request.content.data as Record<string, unknown> | undefined;
      queryClient.invalidateQueries({ queryKey: ["myOrders"] });
      const orderId = typeof data?.orderId === "string" ? data.orderId : null;
      if (orderId) {
        queryClient.invalidateQueries({ queryKey: ["order", orderId] });
        queryClient.invalidateQueries({ queryKey: ["tracking", orderId] });
      }
    });
    return () => sub.remove();
  }, [queryClient]);

  // 3. Taps. useLastNotificationResponse covers the cold start too: the tap that
  // launched the app is waiting here once the JS loads.
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || !navigationReady || initializing) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier + ":" + response.notification.date;
    if (handled.current === id) return;
    handled.current = id;

    const target = targetOf(response.notification.request.content.data as Record<string, unknown>);
    Notifications.clearLastNotificationResponse();
    if (!target) return;
    open(navigation, target, !!session);
    // Data may be stale if the app was asleep when the push came in.
    queryClient.invalidateQueries({ queryKey: ["myOrders"] });
  }, [response, navigationReady, initializing, navigation, session, queryClient]);
}

/**
 * Lands on the target with the main tabs underneath, so Back goes somewhere sensible
 * — and skips the Welcome screen a cold start would otherwise show first.
 */
function open(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>,
  target: PushTarget,
  signedIn: boolean
) {
  if (!navigation.isReady()) return;
  // Order screens need the account; signed out, the Orders tab prompts for sign-in.
  if (target.screen === "OrderTracking" && !signedIn) {
    navigation.reset({ index: 0, routes: [{ name: "Main", params: { screen: "Orders" } }] });
    return;
  }
  const route =
    target.screen === "OrderTracking"
      ? { name: "OrderTracking" as const, params: { orderId: target.orderId } }
      : { name: target.screen };
  navigation.reset({ index: 1, routes: [{ name: "Main" }, route] });
}
