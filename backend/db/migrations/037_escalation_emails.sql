-- Issue #224: an email when a customer keeps waiting for a person.
-- notify_by_email: NULL until the person chooses. Then owners and admins get the emails, and agents do not.
-- escalation_email_sent_at: at most one of these emails per person every 10 minutes (jobs/escalationEmailJob.js).
ALTER TABLE users
  ADD COLUMN notify_by_email boolean,
  ADD COLUMN escalation_email_sent_at timestamptz;
