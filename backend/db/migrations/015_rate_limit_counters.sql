-- Rate limiting (#145): one counter per key and fixed time window. Keys are SHA-256 hashes, so no email
-- address or IP address is stored. Rows older than a day are deleted by the limiter itself.
CREATE TABLE rate_limit_counters (
  key_hash     text        NOT NULL,
  window_start timestamptz NOT NULL,
  hit_count    integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (key_hash, window_start)
);

CREATE INDEX rate_limit_counters_window_start_idx ON rate_limit_counters (window_start);
