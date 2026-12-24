-- Issue #152: from now on, removing a staff member or changing their role cancels the invitations they sent.
-- This cleans up open invitations left behind before that: ones sent by someone who has since been removed, or who
-- is now an agent and so could not send an invitation today.
DELETE FROM user_invitations
USING users
WHERE users.id = user_invitations.invited_by_user_id
  AND users.business_id = user_invitations.business_id
  AND user_invitations.accepted_at IS NULL
  AND (users.deactivated_at IS NOT NULL OR users.role = 'agent');
