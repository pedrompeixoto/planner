# Sync protocol

Single user. Local store is the source of truth on each device; the server is a relay
and backup. Conflict rule: **last write wins per record**.

## Auth

Every request carries `Authorization: Bearer <SYNC_TOKEN>`. The token is a long random
string stored as a Worker secret and entered once on each device. The server compares
it in constant time. No user accounts.

## `POST /sync`

One call both pushes local changes and pulls remote ones.

```jsonc
// request
{
  "deviceId": "…",
  "cursor": 1234,          // highest seq this device has applied; 0 on first sync
  "changes": [ /* full records (Envelope + fields), from the outbox */ ]
}

// response
{
  "cursor": 1301,          // new cursor to store after applying `changes`
  "changes": [ /* records with seq > request.cursor, minus echoes of what was just accepted */ ],
  "more": false,           // true → call again immediately with the new cursor
  "serverTime": 1765700000000
}
```

### Server rules

1. For each incoming record, compare with the stored one (same `type` + `id`):
   accept if `incoming.updatedAt > stored.updatedAt`, or equal and
   `incoming.deviceId > stored.deviceId` (deterministic tie-break). Otherwise ignore it.
   The client still clears it from the outbox; the winning version comes back in the pull.
2. Every accepted write gets the next global `seq` (monotonic integer).
3. Pull returns records with `seq > cursor`, ordered by `seq`, at most 500 per response.
4. The whole request is applied in one D1 batch (atomic).

### Client rules

1. Every local write updates the in-memory/local store **first**, then appends the record id to the outbox.
2. When applying pulled records, use the same LWW comparison against the local copy. A local
   record still in the outbox and newer than the incoming record wins (it will push next round).
3. `updatedAt = Date.now() + clockOffset`, where `clockOffset = serverTime − localTimeAtResponse`
   from the last successful sync. This protects LWW from a device with a wrong clock.
4. **When to sync:** app start / resume; 2 s after the last local write (debounced);
   every 60 s while the web tab is visible; Android WorkManager every 15 min; `:sync` on web.
5. Sync failures are silent apart from a small status indicator. Retry with backoff (2 s → 5 min).

## Server storage (D1)

```sql
CREATE TABLE records (
  type        TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  data        TEXT    NOT NULL,      -- full record JSON
  updated_at  INTEGER NOT NULL,
  device_id   TEXT    NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  seq         INTEGER NOT NULL,
  PRIMARY KEY (type, id)
);
CREATE INDEX records_seq ON records(seq);

CREATE TABLE push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  data        TEXT NOT NULL,         -- PushSubscription JSON
  created_at  INTEGER NOT NULL
);

CREATE TABLE push_sent (
  reminder_id TEXT    NOT NULL,
  fire_at     INTEGER NOT NULL,      -- re-sent if the reminder is rescheduled
  PRIMARY KEY (reminder_id, fire_at)
);
```

The server never interprets entity fields except reminders, for push. New fields need no server change.

## Web Push

| Endpoint | Purpose |
|---|---|
| `GET /push/key` | VAPID public key |
| `POST /push/subscribe` | Store a browser's PushSubscription |
| `POST /push/unsubscribe` | Remove it |

**Cron trigger, every minute:**

1. Load non-deleted reminders with `'web'` in `devices`, their agenda items, those items'
   occurrence records, and the `timeZone` setting. (A few hundred rows at most.)
2. With `shared/recurrence.ts`, compute each reminder's fire times in the window
   `(now − 1h, now]`, converting local date + time to UTC with `timeZone` (`Intl` works in Workers).
   Stale ones (older than 1 h) are skipped.
3. Skip fire times with a `push_sent (reminder_id, fire_at)` row, and occurrences that are done,
   cancelled or deleted.
4. Send the push with title + time to every subscription, insert into `push_sent`.
   Remove subscriptions the push service reports as gone (404/410).

`push_sent` rows older than 7 days are deleted by the same cron.

About 1,440 cron runs a day, well inside the free tier.

## AI for the shopping list

Two endpoints with the same token. They only run when a button is pressed, store nothing and change no
records: the apps apply the answers as normal edits. Model: Llama 3.3 70B on Workers AI (`AI` binding).

| Endpoint | Request | Answer |
|---|---|---|
| `POST /aisles` | `{ items: string[], aisles: string[] }`: names, and the aisles in use | `{ aisles: (string \| null)[] }`, per item; null = not sure |
| `POST /review` | `{ items: { title, amount, units, pack, size }[] }`; `units` besides g and ml (`""` = pieces), `size` = its sizes are needed | `{ sizes: ({ unit, base, each, pack } \| null)[], merge: number[][] }`; `merge` holds positions, the one to keep first |

- At most 100 items per request. Only names, amounts and pack sizes are sent; never notes, meals or recipes.
- A new aisle is one of a fixed set, named in the list's language (English, Portuguese, Spanish, French,
  German or Italian; otherwise English).
- The model repeats each item next to its answer. Answers next to another name are dropped, and so are
  unknown units and sizes that aren't above zero.
- Errors: 400 unreadable request, 401 wrong token, 429 the free daily limit is used up, 502 no usable answer,
  503 no `AI` binding. A worker from before this feature answers 404.
- Cost: about 4 neurons per item and press, plus 4 per item that needs sizes. The free plan has 10,000 a day
  and gives an error past that, not a bill.

## Export / import

`:export` on web writes all non-deleted records as one JSON file (`{ version: 1, records: [...] }`).
Import merges them with the normal LWW rule, then they sync like local edits.
