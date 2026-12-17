package com.quickchop.controller;

import com.quickchop.config.AuthContext;
import com.quickchop.dto.Dtos.WebPushKeyDto;
import com.quickchop.dto.Dtos.WebPushSubscriptionRequest;
import com.quickchop.entity.PushDevice;
import com.quickchop.service.NotificationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

/** Browser push: the public key (anyone) and admin subscriptions. Riders subscribe under /api/rider. */
@RestController
@Tag(name = "Push")
public class PushController {

    private final NotificationService notifications;

    public PushController(NotificationService notifications) {
        this.notifications = notifications;
    }

    @GetMapping("/api/push/web-key")
    @Operation(summary = "VAPID public key for PushManager.subscribe (null when browser push is off)")
    public WebPushKeyDto webKey() {
        return new WebPushKeyDto(notifications.vapidPublicKey());
    }

    @PostMapping("/api/admin/push-subscription")
    @Operation(summary = "Turn on admin alerts in this browser (new orders, support, deliveries)")
    public void subscribeAdmin(@Valid @RequestBody WebPushSubscriptionRequest req) {
        notifications.registerWeb(PushDevice.OwnerType.ADMIN, AuthContext.currentAdmin().id(),
                req.endpoint(), req.p256dh(), req.auth());
    }

    @DeleteMapping("/api/admin/push-subscription")
    @Operation(summary = "Turn off admin alerts in this browser (sign-out)")
    public void unsubscribeAdmin(@Valid @RequestBody WebPushSubscriptionRequest req) {
        notifications.unregister(PushDevice.OwnerType.ADMIN, AuthContext.currentAdmin().id(), req.endpoint());
    }
}
