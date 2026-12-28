-- Issue #230: teams of staff members, and automatic assignment of conversations that need a person.

CREATE TABLE team_members (
  business_id uuid NOT NULL,
  team_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (business_id, team_id) REFERENCES teams (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);
CREATE INDEX team_members_user_idx ON team_members (business_id, user_id);

-- No row means automatic assignment is off. default_team_id: the team of a conversation that has none, or everyone.
CREATE TABLE routing_settings (
  business_id uuid PRIMARY KEY REFERENCES businesses (id) ON DELETE CASCADE,
  auto_assign boolean NOT NULL DEFAULT false,
  default_team_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, default_team_id) REFERENCES teams (business_id, id) ON DELETE SET NULL (default_team_id)
);

-- Round-robin: the next conversation goes to the person who got one automatically the longest ago.
ALTER TABLE users ADD COLUMN last_auto_assigned_at timestamptz;

ALTER TABLE conversation_events DROP CONSTRAINT conversation_events_event_type_check;
ALTER TABLE conversation_events ADD CONSTRAINT conversation_events_event_type_check CHECK (
  event_type IN ('mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed', 'csat_rated', 'rule_used', 'team_changed')
);
