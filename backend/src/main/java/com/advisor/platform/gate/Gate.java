package com.advisor.platform.gate;

import com.fasterxml.jackson.databind.JsonNode;

public interface Gate {
    String id();
    GateResult check(GateContext ctx, JsonNode params);
}
