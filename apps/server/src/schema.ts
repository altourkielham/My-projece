/** SQLite schema (idempotent). Money is stored as integers in the platform currency (SYP has no decimals). */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('customer','owner','driver','admin')),
  email TEXT COLLATE NOCASE,
  phone TEXT,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending','rejected')),
  is_super INTEGER NOT NULL DEFAULT 0,
  is_guest INTEGER NOT NULL DEFAULT 0,
  google_sub TEXT UNIQUE,
  permissions TEXT NOT NULL DEFAULT '{}',
  partner_id TEXT,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_step INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  created_by TEXT,
  last_login_at INTEGER,
  last_seen_at INTEGER,
  notices_seen_at INTEGER,
  deleted_at INTEGER,
  invite_code TEXT,
  invited_by TEXT
);
-- one person may be a customer, a store owner and a driver with the same number: unique inside each app, not across them
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone, role);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email, role);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, status);
CREATE INDEX IF NOT EXISTS idx_users_partner ON users(partner_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  app TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, revoked_at);

CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, first_at INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS otp_codes (id TEXT PRIMARY KEY, phone TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used_at INTEGER, created_at INTEGER NOT NULL, ip TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, created_at);
CREATE TABLE IF NOT EXISTS password_resets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS dev_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, to_addr TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS addresses (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, label TEXT NOT NULL, text TEXT NOT NULL, lat REAL, lng REAL, zone TEXT);
CREATE INDEX IF NOT EXISTS idx_addr_user ON addresses(user_id);

CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'restaurant',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#F26A1B',
  color2 TEXT NOT NULL DEFAULT '#2B1A12',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL,
  hours TEXT NOT NULL DEFAULT '[]',
  holidays TEXT NOT NULL DEFAULT '[]',
  zones TEXT NOT NULL DEFAULT '[]',
  delivery_fee INTEGER NOT NULL DEFAULT 0,
  min_order INTEGER NOT NULL DEFAULT 0,
  free_from INTEGER NOT NULL DEFAULT 0,
  prep_minutes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  is_open INTEGER NOT NULL DEFAULT 1,
  accepting_orders INTEGER NOT NULL DEFAULT 1,
  commission_rate REAL,
  owner_user_id TEXT,
  parent_id TEXT,
  featured INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  payment_method_ids TEXT NOT NULL DEFAULT '["pm_cash"]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_activity_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_partners_kind ON partners(kind, status, sort_order);
CREATE INDEX IF NOT EXISTS idx_partners_parent ON partners(parent_id);

CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, partner_id TEXT NOT NULL REFERENCES partners(id) ON DELETE CASCADE, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_cat_partner ON categories(partner_id, sort_order);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  category_id TEXT,
  name TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  gallery TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  ingredients TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  discount_price INTEGER,
  sizes TEXT NOT NULL DEFAULT '[]',
  option_groups TEXT NOT NULL DEFAULT '[]',
  stock INTEGER,
  available INTEGER NOT NULL DEFAULT 1,
  auto_off INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prod_partner ON products(partner_id, category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_prod_name ON products(name);

CREATE TABLE IF NOT EXISTS payment_methods (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'cash', active INTEGER NOT NULL DEFAULT 1, details TEXT NOT NULL DEFAULT '', account TEXT NOT NULL DEFAULT '', holder TEXT NOT NULL DEFAULT '', qr TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, partner_id TEXT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, starts_at TEXT, ends_at TEXT, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS coupons (id TEXT PRIMARY KEY, code TEXT NOT NULL COLLATE NOCASE UNIQUE, partner_id TEXT, type TEXT NOT NULL CHECK (type IN ('percent','fixed')), value INTEGER NOT NULL, min_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0, per_user INTEGER NOT NULL DEFAULT 0, ends_at TEXT NOT NULL DEFAULT '', new_only INTEGER NOT NULL DEFAULT 0, shown INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES users(id),
  partner_id TEXT NOT NULL REFERENCES partners(id),
  status TEXT NOT NULL,
  items TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT NOT NULL DEFAULT '',
  discount_platform INTEGER NOT NULL DEFAULT 0, -- the part of the discount borne by the platform (its own coupons)
  points_used INTEGER NOT NULL DEFAULT 0, points_value INTEGER NOT NULL DEFAULT 0, -- paid with points: the platform bears it, never the store
  delivery_fee INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  commission_rate REAL NOT NULL DEFAULT 0,
  commission_amount INTEGER NOT NULL DEFAULT 0,
  partner_net INTEGER NOT NULL DEFAULT 0,
  payment_method_id TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid', -- unpaid | review (transfer sent, not yet checked) | paid | refund (to be given back) | refunded
  payment_ref TEXT, payment_proof TEXT NOT NULL DEFAULT '', payment_note TEXT NOT NULL DEFAULT '', payment_at INTEGER, paid_amount INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  address_lat REAL, address_lng REAL,
  zone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  prep_minutes INTEGER,
  reject_reason TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  stock_held INTEGER NOT NULL DEFAULT 1,
  cash_to TEXT NOT NULL DEFAULT '', cash_in_at INTEGER, -- cash at the door: '' belongs to the store, 'platform' to the platform; cash_in_at NULL on a completed order = still with the driver
  rated INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  accepted_at INTEGER, ready_at INTEGER, picked_at INTEGER, delivered_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idem ON orders(customer_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_partner ON orders(partner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

-- every point a customer gains or loses is one line here; the balance is their sum
CREATE TABLE IF NOT EXISTS points (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount INTEGER NOT NULL, kind TEXT NOT NULL, order_id TEXT, key TEXT NOT NULL UNIQUE, note TEXT NOT NULL DEFAULT '', undone INTEGER NOT NULL DEFAULT 0, by_id TEXT, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_points_user ON points(user_id, at);
CREATE INDEX IF NOT EXISTS idx_points_order ON points(order_id);
CREATE INDEX IF NOT EXISTS idx_points_at ON points(at);
CREATE TABLE IF NOT EXISTS stamps (order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, gift INTEGER, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_stamps_user ON stamps(user_id, gift);
CREATE TABLE IF NOT EXISTS gift_phones (print TEXT PRIMARY KEY, order_id TEXT NOT NULL, at INTEGER NOT NULL); -- one first-order gift per phone number, kept as a keyed fingerprint
CREATE TABLE IF NOT EXISTS driver_bonus (id INTEGER PRIMARY KEY AUTOINCREMENT, driver_id TEXT NOT NULL, day TEXT NOT NULL, amount INTEGER NOT NULL, at INTEGER NOT NULL, paid_at INTEGER, UNIQUE (driver_id, day));

CREATE TABLE IF NOT EXISTS request_keys (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS order_events (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE, status TEXT NOT NULL, by_id TEXT, by_name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_oe_order ON order_events(order_id);

CREATE TABLE IF NOT EXISTS drivers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  vehicle TEXT NOT NULL DEFAULT '',
  approval TEXT NOT NULL DEFAULT 'approved' CHECK (approval IN ('pending','approved','rejected')),
  online INTEGER NOT NULL DEFAULT 0,
  busy INTEGER NOT NULL DEFAULT 0,
  lat REAL, lng REAL, last_location_at INTEGER,
  completed INTEGER NOT NULL DEFAULT 0,
  cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS deliveries (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  driver_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('searching','assigned','picked_up','delivered','failed')),
  offered_at INTEGER, assigned_at INTEGER, picked_at INTEGER, delivered_at INTEGER,
  assigned_by TEXT, reassigned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_del_driver ON deliveries(driver_id, status);
CREATE INDEX IF NOT EXISTS idx_del_status ON deliveries(status);

CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, partner_id TEXT, order_id TEXT, user_id TEXT, driver_id TEXT, actor_id TEXT, payload TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
CREATE INDEX IF NOT EXISTS idx_events_partner ON events(partner_id, id);
CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, id);

CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  at INTEGER NOT NULL,
  actor_id TEXT, actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', partner_id TEXT,
  before TEXT, after TEXT,
  result TEXT NOT NULL DEFAULT 'ok', detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '',
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id, at);
CREATE INDEX IF NOT EXISTS idx_audit_partner ON audit_log(partner_id, at);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT);
CREATE TABLE IF NOT EXISTS config_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, state TEXT NOT NULL CHECK (state IN ('draft','published','archived')), data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT, created_at INTEGER NOT NULL, published_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_cfg_state ON config_versions(state, id);
CREATE TABLE IF NOT EXISTS preview_tokens (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL, ok_at INTEGER, fails INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs(user_id);
CREATE INDEX IF NOT EXISTS idx_push_session ON push_subs(session_id);
CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, user_id TEXT, role TEXT, partner_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, read_by TEXT NOT NULL DEFAULT '[]', topic TEXT, url TEXT NOT NULL DEFAULT '', about TEXT);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, at);
CREATE INDEX IF NOT EXISTS idx_notif_at ON notifications(at);
CREATE TABLE IF NOT EXISTS complaints (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, partner_id TEXT, order_number TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', reply TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, thread TEXT NOT NULL, from_role TEXT NOT NULL, from_name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_msg_thread ON messages(thread, at);
CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, order_id TEXT, customer_name TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_reviews_partner ON reviews(partner_id, at);
CREATE TABLE IF NOT EXISTS favorites (user_id TEXT NOT NULL, partner_id TEXT NOT NULL, PRIMARY KEY (user_id, partner_id));
CREATE TABLE IF NOT EXISTS payouts (id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, by_id TEXT);
`;
