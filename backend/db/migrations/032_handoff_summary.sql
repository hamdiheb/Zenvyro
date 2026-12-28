-- A short summary for staff when the AI hands a conversation over (#213). Written by the handoff_summary job after
-- the hand-over, so both are NULL until it is ready, and stay NULL when the AI is unavailable.
ALTER TABLE conversations
  ADD COLUMN handoff_summary text
    CONSTRAINT conversations_handoff_summary_check CHECK (char_length(handoff_summary) <= 1000),
  ADD COLUMN handoff_summary_at timestamptz;
