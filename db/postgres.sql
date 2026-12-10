CREATE TABLE IF NOT EXISTS foundry_records (
  collection text NOT NULL,
  id text NOT NULL,
  payload jsonb NOT NULL CHECK (payload ? 'id' AND payload->>'id' = id),
  PRIMARY KEY (collection, id)
);
CREATE INDEX IF NOT EXISTS foundry_owner ON foundry_records (collection, (payload->>'owner'));
CREATE INDEX IF NOT EXISTS foundry_finder ON foundry_records (collection, (payload->>'finder'));
CREATE INDEX IF NOT EXISTS foundry_scope ON foundry_records (collection, (payload->>'scope'));
CREATE INDEX IF NOT EXISTS foundry_open_window ON foundry_records
  ((payload->>'bucket'), ((payload->>'when') COLLATE "C"))
  WHERE collection = 'reports' AND payload->>'state' = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS foundry_reserved_found ON foundry_records ((payload->>'found'))
  WHERE collection = 'matches' AND payload->>'state' IN ('verified','recovered');
CREATE UNIQUE INDEX IF NOT EXISTS foundry_reserved_lost ON foundry_records ((payload->>'lost'))
  WHERE collection = 'matches' AND payload->>'state' IN ('verified','recovered');
