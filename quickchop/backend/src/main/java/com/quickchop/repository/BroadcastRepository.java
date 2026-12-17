package com.quickchop.repository;

import com.quickchop.entity.Broadcast;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface BroadcastRepository extends JpaRepository<Broadcast, UUID> {
    List<Broadcast> findTop50ByOrderByCreatedAtDesc();
}
