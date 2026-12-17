package com.quickchop.service.push;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * One notification, whatever it is delivered over.
 *
 * @param title  bold first line
 * @param body   the message
 * @param data   string pairs handed to the mobile app when tapped (type, orderId…);
 *               the app uses them to open the right screen
 * @param url    the page a browser notification opens when clicked (web only)
 * @param tag    notifications with the same tag replace each other instead of stacking
 * @param urgent delivered immediately even on a sleeping phone (high priority)
 */
public record PushMessage(String title, String body, Map<String, String> data, String url, String tag, boolean urgent) {

    public static Builder of(String title, String body) {
        return new Builder(title, body);
    }

    public static final class Builder {
        private final String title;
        private final String body;
        private final Map<String, String> data = new LinkedHashMap<>();
        private String url;
        private String tag;
        private boolean urgent = true;

        private Builder(String title, String body) {
            this.title = title;
            this.body = body;
        }

        public Builder data(String key, Object value) {
            if (value != null) data.put(key, String.valueOf(value));
            return this;
        }

        public Builder url(String url) { this.url = url; return this; }
        public Builder tag(String tag) { this.tag = tag; return this; }
        public Builder normalPriority() { this.urgent = false; return this; }

        public PushMessage build() {
            return new PushMessage(title, body, Map.copyOf(data), url, tag, urgent);
        }
    }
}
