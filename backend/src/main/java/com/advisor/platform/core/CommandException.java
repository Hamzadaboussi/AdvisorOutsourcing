package com.advisor.platform.core;

/** A command failed in a way the client should see as an ack with error code. */
public class CommandException extends RuntimeException {
    private final String code;
    private final String extra;

    public CommandException(String code, String message) {
        this(code, message, null);
    }

    public CommandException(String code, String message, String extra) {
        super(message);
        this.code = code;
        this.extra = extra;
    }

    public String code() { return code; }
    public String extra() { return extra; }
}
