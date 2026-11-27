CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL
) STRICT;
CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  citation TEXT NOT NULL,
  url TEXT
) STRICT;
CREATE TABLE adhkar (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  text TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources(id),
  repetitions INTEGER NOT NULL CHECK (repetitions > 0),
  sort_order INTEGER NOT NULL,
  UNIQUE (category_id, sort_order)
) STRICT;
CREATE TABLE reciters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
) STRICT;
CREATE TABLE recordings (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  reciter_id TEXT NOT NULL REFERENCES reciters(id),
  version TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  duration_seconds REAL NOT NULL CHECK (duration_seconds > 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  license TEXT NOT NULL,
  rights_document_key TEXT NOT NULL,
  UNIQUE (category_id, reciter_id, version)
) STRICT;
CREATE TABLE pages (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK (json_valid(value_json))
) STRICT;
CREATE TABLE products (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  specifications_json TEXT NOT NULL CHECK (json_valid(specifications_json)),
  image_key TEXT,
  sort_order INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'coming_soon', 'hidden'))
) STRICT;
CREATE TABLE roles (
  subject TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'reviewer', 'store_manager')),
  PRIMARY KEY (subject, role)
) STRICT;
CREATE TABLE content_versions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('draft', 'reviewed', 'published', 'retired')),
  private_key TEXT NOT NULL UNIQUE,
  public_key TEXT UNIQUE,
  author TEXT NOT NULL,
  reviewer TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (status = 'draft' OR reviewer IS NOT NULL),
  CHECK (status NOT IN ('published', 'retired') OR public_key IS NOT NULL)
) STRICT;
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details_json))
) STRICT;
CREATE TABLE link_routes (
  path TEXT PRIMARY KEY,
  product TEXT NOT NULL,
  description TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 1,
  destination TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE link_route_versions (
  path TEXT NOT NULL REFERENCES link_routes(path),
  version INTEGER NOT NULL,
  destination TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (path, version)
) STRICT;
CREATE TABLE manufacturing_batches (
  id TEXT PRIMARY KEY,
  supplier TEXT NOT NULL,
  product TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  final_url TEXT NOT NULL,
  qr_url TEXT NOT NULL,
  design_version TEXT NOT NULL,
  approved_at TEXT,
  locked_at TEXT,
  inspection TEXT,
  CHECK (locked_at IS NULL OR approved_at IS NOT NULL)
) STRICT;

INSERT INTO categories (id, title, sort_order) VALUES
  ('morning', 'أذكار الصباح', 10), ('evening', 'أذكار المساء', 20), ('travel', 'دعاء السفر', 30);
INSERT INTO link_routes (path, product, description, destination) VALUES
  ('/n/c', 'hanger', 'NFC', '/play'), ('/n/s', 'sticker', 'NFC', '/play'),
  ('/n', 'self', 'NFC', '/play'), ('/q/c', 'hanger', 'QR', '/play'),
  ('/q/s', 'sticker', 'QR', '/play'), ('/q', 'self', 'QR', '/play'),
  ('/nfc', 'compatibility', 'NFC', '/play'), ('/play', 'compatibility', 'Player', '/play');
INSERT INTO link_route_versions (path, version, destination, actor)
SELECT path, current_version, destination, 'system' FROM link_routes;
CREATE TRIGGER protect_link_path_delete BEFORE DELETE ON link_routes BEGIN
  SELECT RAISE(ABORT, 'Published link paths are permanent');
END;
CREATE TRIGGER protect_link_path_update BEFORE UPDATE OF path ON link_routes
WHEN NEW.path != OLD.path BEGIN
  SELECT RAISE(ABORT, 'Published link paths are permanent');
END;
