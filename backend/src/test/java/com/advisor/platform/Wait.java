package com.advisor.platform;

import java.util.function.BooleanSupplier;

public final class Wait {
    private Wait() {}

    public static void until(String what, long timeoutMs, BooleanSupplier cond) {
        long end = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < end) {
            if (cond.getAsBoolean()) return;
            try { Thread.sleep(15); } catch (InterruptedException e) { throw new RuntimeException(e); }
        }
        throw new AssertionError("timed out waiting for: " + what);
    }
}
