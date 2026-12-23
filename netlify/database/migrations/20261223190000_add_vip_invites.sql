-- A VIP client Rey set up by hand. Their private link shows the plan and the day billing starts, and they add their own card.
CREATE TABLE vip_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  plan_id TEXT NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  -- Riverside date of the first charge.
  starts_on DATE NOT NULL
);
ALTER TABLE members ADD COLUMN invite_id UUID REFERENCES vip_invites (id) ON DELETE SET NULL;
CREATE INDEX members_invite_idx ON members (invite_id);
