-- All appointment times are Riverside wall-clock time, stored without a zone.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  deposits_on BOOLEAN NOT NULL DEFAULT FALSE,
  deposit_cents INTEGER NOT NULL DEFAULT 2500 CHECK (deposit_cents BETWEEN 100 AND 50000),
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  -- One line across the top of the homepage. Empty means no banner.
  banner_text TEXT NOT NULL DEFAULT '',
  banner_ends DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE packages (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  min_minutes INTEGER NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 15 AND 660),
  best_for TEXT NOT NULL DEFAULT '',
  outside TEXT NOT NULL DEFAULT '',
  inside TEXT NOT NULL DEFAULT '',
  protection TEXT NOT NULL DEFAULT '',
  best_seller BOOLEAN NOT NULL DEFAULT FALSE,
  promo TEXT NOT NULL DEFAULT '',
  sale_price INTEGER CHECK (sale_price > 0 AND sale_price < price),
  sale_ends DATE,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL
);
INSERT INTO packages (id, name, price, min_minutes, minutes, best_for, outside, inside, protection, best_seller, position) VALUES
  ('simple', 'Simple Detail', 139, 60, 90, 'Well-kept cars that need a refresh', 'Foam pre-wash, two-bucket hand wash, bug and tar removal, wheels, tires and door jambs', 'Vacuum, light wipe-down, streak-free glass', 'Paint sealant that lasts up to 3 months', FALSE, 1),
  ('essentials', 'Essentials Detail', 199, 90, 120, 'Cars that need a real reset', 'Everything in the Simple wash, with wheels, wells and jambs detailed', 'Detailed vacuum, every surface and crevice cleaned and conditioned, light steam', 'Ceramic sealant that lasts 3 to 4 months', TRUE, 2),
  ('deep-clean', 'Deep Clean Detail', 349, 180, 240, 'Stains, pet hair and buildup', 'Full wash, plus clay and iron remover to pull out stuck-on grime', 'Full steam cleaning, seats and carpet shampooed, stains treated', 'Paint sealant that lasts up to 3 months', FALSE, 3),
  ('signature', 'Signature Detail', 469, 240, 300, 'The full restoration', 'Full wash, clay and iron remover, machine polish, black trim restored', 'Deep steam and shampoo, stain and odor removal, fabric and leather protected', 'Ceramic protection on the paint, ceramic coating on the glass', FALSE, 4);

CREATE TABLE addons (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  price_max INTEGER CHECK (price_max > price),
  minutes INTEGER NOT NULL DEFAULT 0 CHECK (minutes BETWEEN 0 AND 480),
  -- The starting minutes are placeholders until Rey saves his own.
  time_is_guess BOOLEAN NOT NULL DEFAULT FALSE,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL
);
INSERT INTO addons (id, name, price, price_max, minutes, time_is_guess, position) VALUES
  ('headlights', 'Headlight restoration', 99, NULL, 30, TRUE, 1),
  ('trim', 'Black trim restoration', 59, NULL, 30, TRUE, 2),
  ('water-spots', 'Hard water spot removal', 99, 179, 45, TRUE, 3),
  ('clay-iron', 'Clay and iron decontamination', 69, NULL, 30, TRUE, 4),
  ('engine-bay', 'Engine bay cleaning', 89, NULL, 30, TRUE, 5),
  ('scratches', 'Light scratch removal', 119, 199, 60, TRUE, 6),
  ('ceramic-glass', 'Ceramic glass coating', 99, NULL, 30, TRUE, 7),
  ('interior-protection', 'Interior protection', 49, NULL, 15, TRUE, 8),
  ('interior-conditioning', 'Interior conditioning', 49, NULL, 15, TRUE, 9),
  ('leather-protection', 'Leather protection', 89, NULL, 30, TRUE, 10),
  ('leather-ceramic', 'Leather ceramic coating', 159, NULL, 60, TRUE, 11),
  ('fabric', 'Fabric protection', 69, NULL, 30, TRUE, 12);

-- Names, price and time are copied in, so editing or deleting a package never changes a booked job.
CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'new', 'confirmed', 'done', 'canceled', 'expired')),
  package_name TEXT NOT NULL,
  addon_names TEXT[] NOT NULL DEFAULT '{}',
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
