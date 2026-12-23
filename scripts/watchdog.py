#!/usr/bin/env python3
"""Watches the hosted run and pushes a phone notification (ntfy) as soon as something looks wrong.

Reads the same ai_event / message / session tables as the audit. Needs DATABASE_URL_IN and NTFY_TOPIC in
the environment; with no NTFY_TOPIC it only prints. Never prints the topic or the database string.
"""
import os, sys, time, urllib.request, urllib.parse
import psycopg2

DB = os.environ.get("DATABASE_URL_IN", "").strip()
TOPIC = os.environ.get("NTFY_TOPIC", "").strip()
EVERY = 60          # seconds between checks
GRACE = 240         # seconds after start before "nothing is happening" counts
REPEAT = 900        # the same problem is repeated at most every 15 minutes
started = time.time()
sent = {}           # problem key -> last time sent
open_problems = set()


def push(title, body, priority="high"):
    print(f"[watchdog] {title}: {body}", flush=True)
    if not TOPIC:
        return
    try:
        req = urllib.request.Request(f"https://ntfy.sh/{TOPIC}", data=body.encode("utf-8"), method="POST",
                                     headers={"Title": title, "Priority": priority, "Tags": "warning" if priority != "default" else "white_check_mark"})
        urllib.request.urlopen(req, timeout=15).read()
    except Exception as e:  # a failed push must never stop the watching
        print("[watchdog] push failed:", type(e).__name__, flush=True)


def one(cur, sql, *a):
    cur.execute(sql, a)
    r = cur.fetchone()
    return r[0] if r else None


def problems(cur):
    found = {}
    age = time.time() - started
    last_ev = one(cur, "select extract(epoch from now() - max(ts)) from ai_event")
    if age > GRACE and (last_ev is None or last_ev > 300):
        found["silent"] = f"No robot or server event for {int(last_ev or 0) // 60} min: the run may be dead."

    cur.execute("select detail, extract(epoch from now() - ts) from ai_event where kind='heartbeat' order by ts desc limit 1")
    hb = cur.fetchone()
    if age > GRACE:
        if not hb or hb[1] > 180:
            found["heartbeat"] = "The server heartbeat stopped (older than 3 min)."
        else:
            d = hb[0] or ""
            if "reader wanted OFFLINE" in d:
                found["offline"] = "The reader is wanted OFFLINE: no advisor is online."
            ch = d.split("channels", 1)[-1].split("frames", 1)[0]
            if "LIVE" not in ch.upper():
                found["channel"] = "The marketplace channel is not live: " + ch.strip(" ,")[:80]

    n_bad = one(cur, "select count(*) from ai_event where kind='ai_call' and level in ('WARN','ERROR') and ts > now() - interval '5 minutes'")
    if n_bad and n_bad >= 5:
        cur.execute("select detail from ai_event where kind='ai_call' and level in ('WARN','ERROR') and ts > now() - interval '5 minutes' order by ts desc limit 1")
        why = (cur.fetchone() or [""])[0][:160]
        key = "limit" if "limit" in why.lower() else "aifail"
        found[key] = f"{n_bad} failed AI calls in 5 min. Last reason: {why}"

    n_msg = one(cur, "select count(*) from message where status='FAILED' and ts > now() - interval '10 minutes'")
    if n_msg:
        found["msgfail"] = f"{n_msg} message(s) failed to send in the last 10 min."

    busy = one(cur, "select count(*) from session where state in ('OFFERED','ACTIVE')")
    replies = one(cur, "select count(*) from ai_event where kind='reply_sent' and ts > now() - interval '10 minutes'")
    if age > 600 and busy and not replies:
        found["noreply"] = f"{busy} chat(s) open but the robots sent no reply for 10 min."

    slow = one(cur, "select avg(ms)/1000.0 from ai_event where kind='reply_sent' and ts > now() - interval '10 minutes' and ms is not null")
    if slow and slow > 60:
        found["slow"] = f"Clients wait {int(slow)} s per reply on average (last 10 min)."
    return found


def main():
    if not DB:
        print("[watchdog] no DATABASE_URL_IN, nothing to watch", flush=True)
        return
    push("Watchdog on", "The run is being watched. You get a message here only when something is wrong.", "default")
    while True:
        try:
            with psycopg2.connect(DB, connect_timeout=15) as con:
                con.autocommit = True
                cur = con.cursor()
                found = problems(cur)
        except Exception as e:
            found = {"db": "The watchdog cannot read the database: " + type(e).__name__}
        now = time.time()
        for k, msg in found.items():
            if now - sent.get(k, 0) > REPEAT:
                sent[k] = now
                push("Robot run: " + k, msg)
            open_problems.add(k)
        for k in list(open_problems):
            if k not in found:
                open_problems.discard(k)
                sent.pop(k, None)
                push("Robot run: " + k + " back to normal", "This problem is gone.", "default")
        time.sleep(EVERY)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
