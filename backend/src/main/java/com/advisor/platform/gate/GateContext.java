package com.advisor.platform.gate;

public record GateContext(String sessionId, String advisorId, String sessionState, String text) {}
