package com.quickchop.repository;

import com.quickchop.entity.PushDevice;
import com.quickchop.entity.PushDevice.OwnerType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PushDeviceRepository extends JpaRepository<PushDevice, UUID> {

    Optional<PushDevice> findByToken(String token);

    List<PushDevice> findByOwnerTypeAndOwnerId(OwnerType ownerType, UUID ownerId);

    List<PushDevice> findByOwnerTypeAndOwnerIdIn(OwnerType ownerType, Collection<UUID> ownerIds);

    List<PushDevice> findByOwnerType(OwnerType ownerType);

    long countByOwnerType(OwnerType ownerType);

    @Query("select count(distinct d.ownerId) from PushDevice d where d.ownerType = :type")
    long countOwners(@Param("type") OwnerType type);

    @Modifying
    @Transactional
    @Query("delete from PushDevice d where d.token = :token")
    int deleteByTokenValue(@Param("token") String token);

    @Modifying
    @Transactional
    @Query("delete from PushDevice d where d.token = :token and d.ownerType = :type and d.ownerId = :owner")
    int deleteOwned(@Param("token") String token, @Param("type") OwnerType type, @Param("owner") UUID owner);

    @Modifying
    @Transactional
    @Query("delete from PushDevice d where d.ownerType = :type and d.ownerId = :owner")
    int deleteAllOwned(@Param("type") OwnerType type, @Param("owner") UUID owner);
}
