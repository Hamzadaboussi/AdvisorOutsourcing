package com.advisor.platform.api;

import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.core.Expectations;
import com.advisor.platform.core.Reconciler;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What the admin looks at to know whether the platform can be trusted right now. */
@RestController
@RequestMapping("/api")
public class IntegrityController {
    private final Expectations expectations;
    private final Reconciler reconciler;
    private final AdapterRegistry adapters;

    public IntegrityController(Expectations expectations, Reconciler reconciler, AdapterRegistry adapters) {
        this.expectations = expectations;
        this.reconciler = reconciler;
        this.adapters = adapters;
    }

    @GetMapping("/assertions")
    public Map<String, Object> assertions(@RequestParam(required = false) String status, @RequestParam(defaultValue = "100") int limit) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("summary", expectations.summary());
        m.put("items", expectations.list(status, limit));
        return m;
    }

    @GetMapping("/integrity")
    public List<Map<String, Object>> integrity(@RequestParam(defaultValue = "100") int limit) {
        return reconciler.issues(limit);
    }

    /** Compare with the marketplace right now instead of waiting for the next round. */
    @PostMapping("/reconcile")
    public Map<String, Object> reconcileNow() {
        for (var a : adapters.all()) reconciler.checkAccount(a.accountId());
        return Map.of("asked", adapters.all().size());
    }
}
