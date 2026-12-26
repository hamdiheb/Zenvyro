-- Issue #179: live events travel between the API and a separate worker (or a second API) through Postgres NOTIFY,
-- which carries at most 8000 bytes. Longer events wait here and are deleted after 30 seconds by the Socket.IO
-- adapter (src/realtime/realtimeCluster.js). The column names are the ones @socket.io/postgres-adapter expects.
CREATE TABLE socket_io_attachments (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  payload bytea NOT NULL
);
CREATE INDEX socket_io_attachments_created_at_idx ON socket_io_attachments (created_at);
