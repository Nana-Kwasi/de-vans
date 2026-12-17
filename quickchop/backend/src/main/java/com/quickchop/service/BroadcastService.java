package com.quickchop.service;

import com.quickchop.config.AdminPrincipal;
import com.quickchop.config.AuthContext;
import com.quickchop.dto.Dtos.BroadcastAudienceDto;
import com.quickchop.dto.Dtos.BroadcastDto;
import com.quickchop.dto.Dtos.BroadcastRequest;
import com.quickchop.entity.Broadcast;
import com.quickchop.entity.Customer;
import com.quickchop.exception.ApiExceptions.BadRequestException;
import com.quickchop.repository.BroadcastRepository;
import com.quickchop.repository.CustomerRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** Admin → every customer messages: push now, SMS once a provider is configured. */
@Service
public class BroadcastService {

    private final BroadcastRepository repo;
    private final CustomerRepository customers;
    private final NotificationService push;
    private final SmsService sms;

    public BroadcastService(BroadcastRepository repo, CustomerRepository customers,
                            NotificationService push, SmsService sms) {
        this.repo = repo;
        this.customers = customers;
        this.push = push;
        this.sms = sms;
    }

    @Transactional(readOnly = true)
    public BroadcastAudienceDto audience() {
        List<Customer> all = customers.findAll();
        return new BroadcastAudienceDto(
                all.size(),
                push.reachableCustomers(),
                all.stream().filter(c -> notBlank(c.getPhoneNumber())).count(),
                sms.isConfigured());
    }

    @Transactional
    public BroadcastDto send(BroadcastRequest req) {
        if (!req.push() && !req.sms()) {
            throw new BadRequestException("Choose at least one channel (push or SMS).");
        }
        String title = req.title().trim();
        String message = req.message().trim();
        List<Customer> all = customers.findAll();

        int pushed = 0;
        if (req.push()) {
            pushed = push.broadcastToCustomers(title, message);
        }
        int texted = 0;
        if (req.sms()) {
            List<String> phones = all.stream().map(Customer::getPhoneNumber)
                    .filter(BroadcastService::notBlank).map(String::trim).distinct().toList();
            texted = sms.send(phones, title + ": " + message);
        }

        List<String> channels = new ArrayList<>();
        if (req.push()) channels.add("PUSH");
        if (req.sms()) channels.add("SMS");

        Broadcast b = new Broadcast();
        b.setTitle(title);
        b.setMessage(message);
        b.setChannels(String.join(",", channels));
        b.setPushRecipients(pushed);
        b.setSmsRecipients(texted);
        try {
            AdminPrincipal admin = AuthContext.currentAdmin();
            b.setSentBy(admin.email());
        } catch (IllegalStateException ignored) {
            // no admin principal (e.g. tests) — leave sender empty
        }
        return toDto(repo.save(b));
    }

    @Transactional(readOnly = true)
    public List<BroadcastDto> recent() {
        return repo.findTop50ByOrderByCreatedAtDesc().stream().map(BroadcastService::toDto).toList();
    }

    private static BroadcastDto toDto(Broadcast b) {
        return new BroadcastDto(b.getId(), b.getTitle(), b.getMessage(), b.getChannels(),
                b.getPushRecipients(), b.getSmsRecipients(), b.getSentBy(), b.getCreatedAt());
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank() && !Objects.equals(s.trim(), "");
    }
}
