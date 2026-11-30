-- Pairs of people an admin has looked at and decided are different people, so the
-- Duplicates screen stops suggesting them. The smaller id is always person_a.
CREATE TABLE not_duplicate (
  person_a   INTEGER NOT NULL REFERENCES person (id),
  person_b   INTEGER NOT NULL REFERENCES person (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by TEXT,
  PRIMARY KEY (person_a, person_b),
  CHECK (person_a < person_b)
);
