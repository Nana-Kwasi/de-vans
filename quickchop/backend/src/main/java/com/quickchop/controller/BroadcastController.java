package com.quickchop.controller;

import com.quickchop.dto.Dtos.BroadcastAudienceDto;
import com.quickchop.dto.Dtos.BroadcastDto;
import com.quickchop.dto.Dtos.BroadcastRequest;
import com.quickchop.service.BroadcastService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/broadcasts")
@Tag(name = "Broadcasts")
@SecurityRequirement(name = "bearerAuth")
public class BroadcastController {

    private final BroadcastService service;

    public BroadcastController(BroadcastService service) {
        this.service = service;
    }

    @GetMapping
    @Operation(summary = "Recent messages sent to all customers (admin)")
    public List<BroadcastDto> recent() {
        return service.recent();
    }

    @GetMapping("/audience")
    @Operation(summary = "How many customers a broadcast would reach per channel (admin)")
    public BroadcastAudienceDto audience() {
        return service.audience();
    }

    @PostMapping
    @Operation(summary = "Send a message to every customer by push and/or SMS (admin)")
    public BroadcastDto send(@Valid @RequestBody BroadcastRequest req) {
        return service.send(req);
    }
}
