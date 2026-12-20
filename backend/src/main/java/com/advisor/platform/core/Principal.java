package com.advisor.platform.core;

public record Principal(String id, String name, String role) {
    public boolean admin() { return "ADMIN".equals(role); }
}
