CREATE TABLE IF NOT EXISTS foundry_records (
  collection text NOT NULL,
  id text NOT NULL,
  payload jsonb NOT NULL CHECK (payload ? 'id' AND payload->>'id' = id),
  PRIMARY KEY (collection, id)
);
CREATE INDEX IF NOT EXISTS foundry_owner ON foundry_records (collection, (payload->>'owner'));
CREATE INDEX IF NOT EXISTS foundry_finder ON foundry_records (collection, (payload->>'finder'));
CREATE INDEX IF NOT EXISTS foundry_scope ON foundry_records (collection, (payload->>'scope'));
CREATE INDEX IF NOT EXISTS foundry_match_lost ON foundry_records ((payload->>'lost')) WHERE collection='matches';
CREATE INDEX IF NOT EXISTS foundry_match_found ON foundry_records ((payload->>'found')) WHERE collection='matches';
CREATE INDEX IF NOT EXISTS foundry_recent_reports ON foundry_records ((payload->>'owner'), ((payload->>'created')::bigint))
  WHERE collection='reports' AND payload->>'scope'='campus';
CREATE INDEX IF NOT EXISTS foundry_review_queue ON foundry_records (((payload->>'created')::bigint), id)
  WHERE collection='matches' AND payload->>'scope'='campus' AND payload->>'state'='review';
CREATE INDEX IF NOT EXISTS foundry_open_window ON foundry_records
  ((payload->>'bucket'), ((payload->>'when') COLLATE "C"))
  WHERE collection = 'reports' AND payload->>'state' = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS foundry_reserved_found ON foundry_records ((payload->>'found'))
  WHERE collection = 'matches' AND payload->>'state' IN ('verified','recovered');
CREATE UNIQUE INDEX IF NOT EXISTS foundry_reserved_lost ON foundry_records ((payload->>'lost'))
  WHERE collection = 'matches' AND payload->>'state' IN ('verified','recovered');
CREATE INDEX IF NOT EXISTS foundry_activity_recent ON foundry_records
  ((coalesce(payload->>'recoveredAt',payload->>'created')::bigint) DESC, id)
  WHERE collection='reports' AND payload->>'scope'='campus'
    AND (payload->>'state'<>'recovered' OR (payload->>'kind'='found' AND payload ? 'recoveredAt'));
