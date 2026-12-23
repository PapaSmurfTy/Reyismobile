-- Rey's own login. The password is kept only as a salted scrypt hash.
CREATE TABLE admin_login (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash TEXT NOT NULL,
  -- Fingerprint of the setup code that last set the password, so each code works once.
  used_setup_code TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only a fingerprint of each sign-in cookie is kept, so a copy of this table can't be used to sign in.
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE login_tries (
  visitor TEXT NOT NULL,
  tried_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX login_tries_by_time ON login_tries (tried_at);
