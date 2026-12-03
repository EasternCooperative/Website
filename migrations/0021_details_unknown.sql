-- "They led something" with no record of what. Two placeholder activities stand in for the
-- activity a role cannot name yet, so the person is counted (Total, Last led, the Activity stage
-- of the journey, or program coordination on the staff side) without claiming experience in any
-- type. The role's event says where. When the real activity turns up, change the role's activity.
-- Their types ("Unspecified" for leading, "Unspecified program" for coordination) are kept out of
-- every type list, column, and filter by the bootstrap loader. Data only, so it is safe to rerun.

INSERT OR IGNORE INTO activity_type (name, kind) VALUES
  ('Unspecified', 'teaching'),
  ('Unspecified program', 'staff');

INSERT INTO activity (name, scope, type)
SELECT 'Led something (details unknown)', 'activity', 'Unspecified'
WHERE NOT EXISTS (
  SELECT 1 FROM activity WHERE name = 'Led something (details unknown)' AND deleted_at IS NULL
);

INSERT INTO activity (name, scope, type)
SELECT 'Coordinated a program (details unknown)', 'coordination', 'Unspecified program'
WHERE NOT EXISTS (
  SELECT 1 FROM activity WHERE name = 'Coordinated a program (details unknown)' AND deleted_at IS NULL
);
