package com.quickchop.service;

import com.quickchop.entity.PushDevice;
import com.quickchop.config.AuthContext;
import com.quickchop.dto.Dtos.*;
import com.quickchop.entity.Customer;
import com.quickchop.exception.ApiExceptions.NotFoundException;
import com.quickchop.repository.CustomerRepository;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class CustomerService {

    private final CustomerRepository repo;
    private final NotificationService notifications;

    public CustomerService(CustomerRepository repo, NotificationService notifications) {
        this.repo = repo;
        this.notifications = notifications;
    }

    /** Create (or return existing) profile for the currently-authenticated Supabase user. */
    public CustomerDto createProfile(CustomerRequest req) {
        UUID authId = AuthContext.currentSupabaseAuthId();
        Customer customer = repo.findBySupabaseAuthId(authId).orElseGet(Customer::new);
        customer.setSupabaseAuthId(authId);
        customer.setFullName(req.fullName());
        customer.setEmail(req.email());
        customer.setPhoneNumber(req.phoneNumber());
        customer.setDefaultAddress(req.defaultAddress());
        return toDto(repo.save(customer));
    }

    public CustomerDto getMe() {
        return toDto(currentEntity());
    }

    public java.util.List<CustomerDto> listAll() {
        return repo.findAll().stream().map(CustomerService::toDto).toList();
    }

    /** Old app builds: the token alone. Kept so they keep registering after the update. */
    public void updateFcmToken(String token) {
        registerPushToken(token, null);
    }

    public void registerPushToken(String token, String platform) {
        notifications.registerApp(PushDevice.OwnerType.CUSTOMER, currentEntity().getId(), token, platform);
    }

    public void removePushToken(String token) {
        notifications.unregister(PushDevice.OwnerType.CUSTOMER, currentEntity().getId(), token);
    }

    /** The Customer row for the current request, resolved from the Supabase auth id. */
    public Customer currentEntity() {
        UUID authId = AuthContext.currentSupabaseAuthId();
        return repo.findBySupabaseAuthId(authId)
                .orElseThrow(() -> new NotFoundException(
                        "No customer profile yet. Call POST /api/customers first."));
    }

    public Customer getById(UUID id) {
        return repo.findById(id)
                .orElseThrow(() -> new NotFoundException("Customer not found: " + id));
    }

    static CustomerDto toDto(Customer c) {
        return new CustomerDto(c.getId(), c.getFullName(), c.getEmail(), c.getPhoneNumber(),
                c.getDefaultAddress(), c.getCreatedAt());
    }
}
