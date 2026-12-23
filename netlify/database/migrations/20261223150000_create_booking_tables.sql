-- All appointment times are Riverside wall-clock time, stored without a zone.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  deposits_on BOOLEAN NOT NULL DEFAULT FALSE,
  deposit_cents INTEGER NOT NULL DEFAULT 2500 CHECK (deposit_cents BETWEEN 100 AND 50000),
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  -- Package id to minutes, only for packages whose time Rey has changed.
  job_minutes JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'new', 'confirmed', 'done', 'canceled', 'expired')),
  package_id TEXT NOT NULL,
  addon_ids TEXT[] NOT NULL DEFAULT '{}',
  price_cents INTEGER NOT NULL,
  starts_at TIMESTAMP NOT NULL,
  job_minutes INTEGER NOT NULL CHECK (job_minutes BETWEEN 15 AND 660),
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  blocked_until TIMESTAMP NOT NULL GENERATED ALWAYS AS (starts_at + make_interval(mins => job_minutes + break_minutes)) STORED,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  deposit_cents INTEGER NOT NULL DEFAULT 0,
  deposit_paid_at TIMESTAMPTZ,
  stripe_session_id TEXT UNIQUE,
  hold_expires_at TIMESTAMPTZ,
  -- Rey ticks this after adding the job to DetailerMade by hand, so its texts go out.
  in_detailermade BOOLEAN NOT NULL DEFAULT FALSE,
  -- Two live bookings can never overlap, even when customers submit at the same moment.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (tsrange(starts_at, blocked_until) WITH &&)
    WHERE (status IN ('pending_payment', 'new', 'confirmed'))
);
CREATE INDEX bookings_starts_at_idx ON bookings (starts_at);
CREATE INDEX bookings_phone_idx ON bookings (phone);

-- Times Rey can't work: days off, and jobs that are only in DetailerMade.
CREATE TABLE time_off (
  id SERIAL PRIMARY KEY,
  starts_at TIMESTAMP NOT NULL,
  ends_at TIMESTAMP NOT NULL CHECK (ends_at > starts_at)
);

-- What Rey has texted each client from the admin.
CREATE TABLE messages (
  id SERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  booking_id UUID REFERENCES bookings (id),
  body TEXT NOT NULL,
  sent_via TEXT NOT NULL DEFAULT 'phone',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX messages_phone_idx ON messages (phone, created_at);
