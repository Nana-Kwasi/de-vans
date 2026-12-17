package com.quickchop.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;
import java.util.UUID;

/** A message an admin sent to every customer. See migration V22. */
@Entity
@Table(name = "broadcasts")
public class Broadcast {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 120)
    private String title;

    @Column(nullable = false, columnDefinition = "text")
    private String message;

    /** Comma list of channels used: PUSH, SMS. */
    @Column(nullable = false, length = 40)
    private String channels;

    @Column(name = "push_recipients", nullable = false)
    private int pushRecipients;

    @Column(name = "sms_recipients", nullable = false)
    private int smsRecipients;

    @Column(name = "sent_by", length = 160)
    private String sentBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    public UUID getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getChannels() { return channels; }
    public void setChannels(String channels) { this.channels = channels; }
    public int getPushRecipients() { return pushRecipients; }
    public void setPushRecipients(int pushRecipients) { this.pushRecipients = pushRecipients; }
    public int getSmsRecipients() { return smsRecipients; }
    public void setSmsRecipients(int smsRecipients) { this.smsRecipients = smsRecipients; }
    public String getSentBy() { return sentBy; }
    public void setSentBy(String sentBy) { this.sentBy = sentBy; }
    public OffsetDateTime getCreatedAt() { return createdAt; }
}
