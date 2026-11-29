-- What leaders offered to lead at an event, before anyone knows it will happen. These are
-- kept apart from role (who actually led) so the leading history stays true: an offer that
-- fell through never counts as experience. The genre a leader picked on the call-for-leaders
-- form rarely matches our activity types, so genre_map remembers the type someone chose for
-- each genre, and the next call starts from that.
CREATE TABLE offer (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id    INTEGER NOT NULL REFERENCES event (id),
  person_id   INTEGER REFERENCES person (id),   -- null until the leader is matched to a person
  leader_name TEXT NOT NULL,                    -- as written on the form, kept for matching later
  title       TEXT NOT NULL,
  genre       TEXT,                             -- the form's own wording, mapped through genre_map
  length      TEXT,
  status      TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'confirmed', 'withdrawn')),
  source_ref  TEXT,                             -- form, entry, and item, so a re-import never doubles
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at  TEXT,
  created_by  TEXT,
  updated_by  TEXT
);
CREATE INDEX offer_event ON offer (event_id);
CREATE INDEX offer_person ON offer (person_id) WHERE person_id IS NOT NULL;
CREATE UNIQUE INDEX offer_source_unique ON offer (source_ref) WHERE source_ref IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE genre_map (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  genre      TEXT NOT NULL,
  type       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT,
  created_by TEXT,
  updated_by TEXT
);
CREATE UNIQUE INDEX genre_map_unique ON genre_map (lower(genre)) WHERE deleted_at IS NULL;
