package com.advisor.platform.gate;

public record GateResult(boolean passed, String gate, String reason) {
    public static GateResult ok() { return new GateResult(true, null, null); }
    public static GateResult block(String gate, String reason) { return new GateResult(false, gate, reason); }
}
