-- See spec/sync-protocol.md "Server storage (D1)"
CREATE TABLE records (
  type        TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  data        TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL,
  device_id   TEXT    NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  seq         INTEGER NOT NULL,
  PRIMARY KEY (type, id)
);
CREATE INDEX records_seq ON records(seq);

CREATE TABLE push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  data        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE push_sent (
  reminder_id TEXT    NOT NULL,
  fire_at     INTEGER NOT NULL,
  PRIMARY KEY (reminder_id, fire_at)
);
