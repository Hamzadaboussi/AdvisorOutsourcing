package com.advisor.platform.store;

import java.time.Instant;

public record Sess(
        String id, String accountId, String externalId, String clientName, String clientHint,
        String state, String advisorId, Instant offeredAt, Instant offerExpiresAt,
        Instant startedAt, Instant endAt, long packMs, String overReason, Instant endedAt) {}
