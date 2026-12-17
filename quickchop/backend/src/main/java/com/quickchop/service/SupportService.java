package com.quickchop.service;

import com.quickchop.service.push.PushMessage;
import com.quickchop.dto.Dtos.*;
import com.quickchop.entity.Customer;
import com.quickchop.entity.SupportTicket;
import com.quickchop.exception.ApiExceptions.NotFoundException;
import com.quickchop.repository.SupportTicketRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

@Service
public class SupportService {

    private final SupportTicketRepository repo;
    private final CustomerService customerService;
    private final EmailService emailService;
    private final NotificationService notifications;
    private final String businessName;

    public SupportService(SupportTicketRepository repo, CustomerService customerService,
                          EmailService emailService, NotificationService notifications,
                          @Value("${quickchop.business-name:Qooka Qooks Restaurant}") String businessName) {
        this.repo = repo;
        this.customerService = customerService;
        this.emailService = emailService;
        this.notifications = notifications;
        this.businessName = businessName;
    }

    /** Create a ticket for the currently-authenticated customer. */
    public SupportTicketDto create(SupportTicketRequest req) {
        Customer c = customerService.currentEntity();
        SupportTicket t = new SupportTicket();
        t.setCustomerId(c.getId());
        t.setName(c.getFullName());
        t.setEmail(c.getEmail());
        t.setPhone(c.getPhoneNumber());
        t.setCategory(req.category());
        t.setOrderNumber(req.orderNumber());
        t.setMessage(req.message());
        t.setStatus("OPEN");
        SupportTicket saved = repo.save(t);

        // Tickets used to land in the database and wait to be noticed. Sending is async
        // and swallows its own failures, so a mail problem cannot fail the customer's
        // request — they have still raised a ticket either way.
        emailService.sendToSupport(
                EmailTemplates.supportSubject(saved),
                EmailTemplates.supportText(saved),
                EmailTemplates.supportHtml(businessName, saved));
        notifications.toAdmins(PushMessage.of(
                        "New support request" + (saved.getCategory() == null ? "" : " · " + saved.getCategory()),
                        (saved.getName() == null ? "A customer" : saved.getName()) + ": " + preview(saved.getMessage()))
                .url("/support").tag("ticket-" + saved.getId())
                .data("type", "support").data("ticketId", saved.getId()).build());

        return toDto(saved);
    }

    public List<SupportTicketDto> listAll(String status) {
        List<SupportTicket> list = (status == null || status.isBlank())
                ? repo.findAllByOrderByCreatedAtDesc()
                : repo.findByStatusOrderByCreatedAtDesc(status);
        return list.stream().map(SupportService::toDto).toList();
    }

    public SupportTicketDto updateStatus(UUID id, String status) {
        SupportTicket t = repo.findById(id)
                .orElseThrow(() -> new NotFoundException("Ticket not found: " + id));
        String before = t.getStatus();
        t.setStatus(status);
        SupportTicket saved = repo.save(t);
        if (t.getCustomerId() != null && status != null && !status.equalsIgnoreCase(before)) {
            notifications.toCustomer(t.getCustomerId(), PushMessage.of(
                            "Your support request",
                            switch (status.toUpperCase()) {
                                case "RESOLVED", "CLOSED" -> "We've resolved your request. Reply from Help & Support if you still need us.";
                                case "IN_PROGRESS" -> "We're looking into your request now.";
                                case "OPEN" -> "We've reopened your request and will be in touch.";
                                default -> "Your request is now " + status.toLowerCase().replace('_', ' ') + ".";
                            })
                    .tag("ticket-" + t.getId())
                    .data("type", "support").data("ticketId", t.getId()).normalPriority().build());
        }
        return toDto(saved);
    }

    private static String preview(String s) {
        if (s == null) return "";
        String one = s.replaceAll("\\s+", " ").trim();
        return one.length() > 90 ? one.substring(0, 87) + "…" : one;
    }

    static SupportTicketDto toDto(SupportTicket t) {
        return new SupportTicketDto(t.getId(), t.getCustomerId(), t.getName(), t.getEmail(), t.getPhone(),
                t.getCategory(), t.getOrderNumber(), t.getMessage(), t.getStatus(), t.getCreatedAt());
    }
}
