package com.quickchop.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Sends SMS to customers. No provider is wired yet: until one is, {@link #isConfigured()}
 * is false, the admin console shows SMS as "not set up", and {@link #send} only logs.
 *
 * To integrate a provider (Hubtel, Arkesel, mNotify, Twilio…): set sms.api-key (and any
 * sender id) in config, then replace the body of {@link #sendOne} with the provider's
 * HTTP call. Nothing else needs to change.
 */
@Service
public class SmsService {

    private static final Logger log = LoggerFactory.getLogger(SmsService.class);

    private final String apiKey;
    private final String senderId;

    public SmsService(@Value("${sms.api-key:}") String apiKey,
                      @Value("${sms.sender-id:QookaQooks}") String senderId) {
        this.apiKey = apiKey;
        this.senderId = senderId;
    }

    public boolean isConfigured() {
        return apiKey != null && !apiKey.isBlank();
    }

    /** Sends the text to each number; returns how many were accepted by the provider. */
    public int send(List<String> phoneNumbers, String text) {
        if (!isConfigured()) {
            log.info("[sms:disabled] would send to {} numbers: {}", phoneNumbers.size(), text);
            return 0;
        }
        int ok = 0;
        for (String phone : phoneNumbers) {
            try {
                if (sendOne(phone, text)) ok++;
            } catch (Exception e) {
                log.warn("[sms] failed for {}: {}", mask(phone), e.getMessage());
            }
        }
        return ok;
    }

    /** Provider call goes here. */
    private boolean sendOne(String phone, String text) {
        log.info("[sms:stub] sender={} to={} -> {}", senderId, mask(phone), text);
        return false;
    }

    private static String mask(String phone) {
        if (phone == null || phone.length() < 4) return "<none>";
        return "…" + phone.substring(phone.length() - 4);
    }
}
