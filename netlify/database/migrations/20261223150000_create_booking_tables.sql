-- All appointment times are Riverside wall-clock time, stored without a zone.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- What customers pay online when they book, and through which connected account.
  charge TEXT NOT NULL DEFAULT 'nothing' CHECK (charge IN ('nothing', 'deposit', 'full')),
  payment_provider TEXT CHECK (payment_provider IN ('stripe', 'whop')),
  deposit_cents INTEGER NOT NULL DEFAULT 2500 CHECK (deposit_cents BETWEEN 100 AND 50000),
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  -- One line across the top of the homepage. Empty means no banner.
  banner_text TEXT NOT NULL DEFAULT '',
  banner_ends DATE,
  show_interior BOOLEAN NOT NULL DEFAULT TRUE,
  show_exterior BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE packages (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category TEXT NOT NULL CHECK (category IN ('full', 'interior', 'exterior')),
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
  time_is_guess BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL
);
INSERT INTO packages (id, category, name, price, min_minutes, minutes, best_for, outside, inside, protection, best_seller, time_is_guess, position) VALUES
  ('simple', 'full', 'Simple Detail', 139, 60, 90, 'Well-kept cars that need a refresh', 'Foam pre-wash, two-bucket hand wash, bug and tar removal, wheels, tires and door jambs', 'Vacuum, light wipe-down, streak-free glass', 'Paint sealant that lasts up to 3 months', FALSE, FALSE, 1),
  ('essentials', 'full', 'Essentials Detail', 199, 90, 120, 'Cars that need a real reset', 'Everything in the Simple wash, with wheels, wells and jambs detailed', 'Detailed vacuum, every surface and crevice cleaned and conditioned, light steam', 'Ceramic sealant that lasts 3 to 4 months', TRUE, FALSE, 2),
  ('deep-clean', 'full', 'Deep Clean Detail', 349, 180, 240, 'Stains, pet hair and buildup', 'Full wash, plus clay and iron remover to pull out stuck-on grime', 'Full steam cleaning, seats and carpet shampooed, stains treated', 'Paint sealant that lasts up to 3 months', FALSE, FALSE, 3),
  ('signature', 'full', 'Signature Detail', 469, 240, 300, 'The full restoration', 'Full wash, clay and iron remover, machine polish, black trim restored', 'Deep steam and shampoo, stain and odor removal, fabric and leather protected', 'Ceramic protection on the paint, ceramic coating on the glass', FALSE, FALSE, 4),
  ('interior-essentials', 'interior', 'Interior Essentials', 129, 90, 120, 'Lightly used interiors that need a refresh', '', 'Carpets, seats and trunk vacuumed, dash, vents and crevices cleaned, floor mats deep cleaned, light steam, surfaces conditioned, glass cleaned, light odor treatment', '', FALSE, FALSE, 5),
  ('interior-deep-clean', 'interior', 'Interior Deep Clean', 189, 180, 240, 'Visible dirt or light stains', '', 'Full vacuum and steam cleaning, carpet, seats and upholstery shampooed, light stains removed, floor mats deep cleaned, surfaces conditioned, glass cleaned, odor treatment', '', TRUE, FALSE, 6),
  ('interior-signature', 'interior', 'Interior Signature', 259, 180, 240, 'Heavy use or years of buildup', '', 'Full vacuum, steam cleaning and sanitizing, carpet, seats and upholstery shampooed, deep stain and odor removal, floor mats deep cleaned, glass cleaned', 'Fabric and leather protected for up to 3 months', FALSE, TRUE, 7),
  ('exterior-essentials', 'exterior', 'Exterior Essentials', 89, 45, 60, 'Well-kept cars that need a quick wash', 'Foam pre-wash, hand wash, bug and tar removal, wheels, tires, wells and door jambs, tire dressing, glass cleaned', '', 'Paint sealant that lasts up to 3 months', FALSE, TRUE, 8),
  ('exterior-deep-clean', 'exterior', 'Exterior Deep Clean', 179, 90, 120, 'Rough paint or buildup', 'Foam pre-wash, hand wash, bug and tar removal, clay and iron remover, wheels, wells and jambs detailed, tire dressing, glass cleaned', '', 'Ceramic sealant that lasts 3 to 4 months', TRUE, TRUE, 9),
  ('exterior-signature', 'exterior', 'Exterior Signature', 299, 150, 180, 'Dull paint, light flaws or maximum shine', 'Foam pre-wash, hand wash, bug and tar removal, clay and iron remover, machine polish, wheels, wells and jambs detailed, glass cleaned', '', 'Ceramic protection on the paint, black trim restored with UV protection for up to 1 year', FALSE, TRUE, 10);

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
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'done', 'canceled', 'expired')),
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
  -- Asked for online at booking time. What actually came in is in payments.
  due_now_cents INTEGER NOT NULL DEFAULT 0,
  hold_expires_at TIMESTAMPTZ,
  -- Rey ticks this after adding the job to DetailerMade by hand, so its texts go out.
  in_detailermade BOOLEAN NOT NULL DEFAULT FALSE,
  -- When the Grok bot was told about this booking, and when it said Rey has the Instagram message.
  bot_told_at TIMESTAMPTZ,
  bot_sent_at TIMESTAMPTZ,
  -- Two live bookings can never overlap, even when customers submit at the same moment.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (tsrange(starts_at, blocked_until) WITH &&)
    WHERE (status IN ('pending_payment', 'confirmed'))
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

-- Rey's own Stripe or Whop account. "sealed" holds the key and webhook secret, encrypted with PAYMENTS_SECRET from Netlify's settings.
CREATE TABLE payment_accounts (
  provider TEXT PRIMARY KEY CHECK (provider IN ('stripe', 'whop')),
  sealed TEXT NOT NULL,
  key_end TEXT NOT NULL,
  live BOOLEAN NOT NULL,
  account_name TEXT NOT NULL DEFAULT '',
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE plans (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  about TEXT NOT NULL DEFAULT '',
  free_days INTEGER NOT NULL DEFAULT 14 CHECK (free_days BETWEEN 0 AND 31),
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL
);
INSERT INTO plans (id, name, price, about, free_days, position) VALUES
  ('vip-clean', 'VIP Clean', 149, 'A Simple Detail every 2 weeks, plus priority booking.', 14, 1),
  ('vip-protect', 'VIP Protect', 249, 'An Essentials Detail every 2 weeks, 15% off add-ons, and first pick of times.', 14, 2);

-- Plan name and price are copied in, so editing a plan never changes what a current member pays.
CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The private link a member uses to see or cancel their plan.
  token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'trialing', 'active', 'past_due', 'canceled')),
  ending BOOLEAN NOT NULL DEFAULT FALSE,
  plan_name TEXT NOT NULL,
  price INTEGER NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  -- Exactly what they agreed to, and when.
  consent TEXT NOT NULL,
  consented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  provider TEXT NOT NULL CHECK (provider IN ('stripe', 'whop')),
  subscription_id TEXT UNIQUE,
  next_charge_at TIMESTAMPTZ
);

-- A link Rey sends so a customer can pay the rest of a job.
CREATE TABLE payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings (id),
  cents INTEGER NOT NULL CHECK (cents BETWEEN 100 AND 500000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

-- Every payment that came in, once each. The id is the provider's own.
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  cents INTEGER NOT NULL,
  booking_id UUID REFERENCES bookings (id),
  member_id UUID REFERENCES members (id),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX payments_booking_idx ON payments (booking_id);
