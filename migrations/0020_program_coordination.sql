-- Program coordination as its own kind of activity. Running the Evening Sing, the Closing
-- Program, Late Night, Programs for All, or live music is a different job from leading a class or
-- activity, and is staff work like the snacks coordinator, so it is counted with staff, never as
-- leading. activity.scope gains 'coordination' and loses 'program', swapped the same way as in
-- 0018 and 0019 (views dropped, column renamed, added, copied, dropped, views recreated).
--   * 'program' roles ("led something at the Sing") become 'activity', keeping their subject type.
--   * staff activities of type 'Program' become 'coordination', typed by the program they run.
--   * Staff-side predicates in both views cover 'staff' and 'coordination'.
-- Class or activity records that are really a program (an "Evening Sing" led as a class) are left
-- alone here: scripts/consolidate-programs.mjs finds them for review so nobody is counted twice.
-- Not rerunnable: ADD COLUMN fails on a second run. Back up and take a bookmark first.

DROP VIEW person_journey;
DROP VIEW person_engagement;

ALTER TABLE activity RENAME COLUMN scope TO scope_old;
ALTER TABLE activity ADD COLUMN scope TEXT NOT NULL DEFAULT 'class'
  CHECK (scope IN ('class', 'activity', 'staff', 'coordination'));
UPDATE activity SET scope = CASE
  WHEN scope_old = 'program' THEN 'activity'
  WHEN scope_old = 'staff' AND type = 'Program' THEN 'coordination'
  ELSE scope_old
END;
ALTER TABLE activity DROP COLUMN scope_old;

-- The programs are the types of coordination. They are staff types, and a type counts as a
-- program type when it holds coordination activities, so the scope is the only place that says so.
-- Only the types the converted activities need are created here: the staff importer and the
-- Activities tab add a program (Closing Program, say) along with its first activity.
CREATE TEMP TABLE program_type AS
SELECT DISTINCT CASE
  WHEN name LIKE '%Evening Sing%' THEN 'Evening Sing'
  WHEN name LIKE '%Evening Program%' THEN 'Evening Program'
  WHEN name LIKE '%Live Music%' THEN 'Live Music'
  WHEN name LIKE '%Late Night%' THEN 'Late Night'
  WHEN name LIKE '%Programs for All%' THEN 'Programs for All'
  WHEN name LIKE '%Closing Program%' THEN 'Closing Program'
END AS name
FROM activity WHERE scope = 'coordination' AND type = 'Program';
INSERT OR IGNORE INTO activity_type (name, kind) SELECT name, 'staff' FROM program_type WHERE name IS NOT NULL;
DROP TABLE program_type;
UPDATE activity SET type = CASE
  WHEN name LIKE '%Evening Sing%' THEN 'Evening Sing'
  WHEN name LIKE '%Evening Program%' THEN 'Evening Program'
  WHEN name LIKE '%Live Music%' THEN 'Live Music'
  WHEN name LIKE '%Late Night%' THEN 'Late Night'
  WHEN name LIKE '%Programs for All%' THEN 'Programs for All'
  WHEN name LIKE '%Closing Program%' THEN 'Closing Program'
  ELSE type
END
WHERE scope = 'coordination' AND type = 'Program';
-- Only when nothing is left under it. A coordinator role with an unexpected name keeps the type.
DELETE FROM activity_type
 WHERE name = 'Program' AND kind = 'staff'
   AND NOT EXISTS (SELECT 1 FROM activity WHERE type = 'Program');

CREATE VIEW person_journey AS
SELECT
  p.id AS person_id,
  p.name,
  p.status,
  p.mentor,
  (SELECT MIN(e.year) FROM registration r JOIN event e ON e.id = r.event_id
     WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.status != 'cancelled') AS first_attended_year,
  (SELECT MIN(y) FROM (
     SELECT COALESCE(e.year, CAST(substr(v.created_at, 1, 4) AS INTEGER)) AS y
       FROM volunteer v LEFT JOIN event e ON e.id = v.event_id
      WHERE v.person_id = p.id AND v.deleted_at IS NULL
     UNION ALL
     SELECT e.year FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
      WHERE l.person_id = p.id AND l.deleted_at IS NULL
        AND (l.leadership_type = 'assisting' OR a.scope IN ('staff', 'coordination')))) AS first_volunteer_year,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'activity') AS first_activity_year,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'class') AS first_class_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'activity') AS activities_led,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'class') AS classes_led,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope IN ('staff', 'coordination')) AS first_staff_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope IN ('staff', 'coordination')) AS staff_led,
  (SELECT COUNT(*) FROM volunteer v WHERE v.person_id = p.id AND v.deleted_at IS NULL) AS volunteer_count,
  (SELECT COUNT(DISTINCT r.event_id) FROM registration r
     WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.status != 'cancelled') AS events_registered,
  (SELECT MIN(CAST(substr(s.started_on, 1, 4) AS INTEGER)) FROM service s
     WHERE s.person_id = p.id AND s.deleted_at IS NULL) AS first_service_year,
  (SELECT COUNT(*) FROM service s WHERE s.person_id = p.id AND s.deleted_at IS NULL) AS service_terms,
  (SELECT COUNT(*) FROM service s WHERE s.person_id = p.id AND s.deleted_at IS NULL
     AND (s.ended_on IS NULL OR s.ended_on >= date('now'))) AS serving_now,
  EXISTS (SELECT 1 FROM service s WHERE s.person_id = p.id AND s.deleted_at IS NULL
     AND (s.ended_on IS NULL OR s.ended_on >= date('now')) AND s.body = 'Board of Directors') AS on_board_now,
  (EXISTS (SELECT 1 FROM membership m WHERE m.person_id = p.id AND m.deleted_at IS NULL)
     OR EXISTS (SELECT 1 FROM donation d WHERE d.person_id = p.id AND d.deleted_at IS NULL)) AS supporter,
  (SELECT MAX(y) FROM (
     SELECT MAX(e.year) AS y FROM registration r JOIN event e ON e.id = r.event_id
       WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.status != 'cancelled'
     UNION ALL
     SELECT MAX(e.year) FROM role l JOIN event e ON e.id = l.event_id
       WHERE l.person_id = p.id AND l.deleted_at IS NULL
     UNION ALL
     SELECT MAX(COALESCE(e.year, CAST(substr(v.created_at, 1, 4) AS INTEGER))) FROM volunteer v
       LEFT JOIN event e ON e.id = v.event_id WHERE v.person_id = p.id AND v.deleted_at IS NULL)) AS last_active_year,
  EXISTS (SELECT 1 FROM outreach o WHERE o.person_id = p.id AND o.deleted_at IS NULL
     AND o.status = 'do_not_contact') AS do_not_contact
FROM person p
WHERE p.deleted_at IS NULL AND p.erased_at IS NULL;

CREATE VIEW person_engagement AS
SELECT
  p.id AS person_id,
  p.name,
  p.status,
  p.mentor,
  (SELECT COUNT(DISTINCT r.event_id) FROM registration r
     WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.status != 'cancelled') AS events_registered,
  (SELECT COUNT(DISTINCT r.event_id) FROM registration r
     WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.attended = 1) AS events_attended,
  (SELECT MAX(e.year) FROM registration r JOIN event e ON e.id = r.event_id
     WHERE r.person_id = p.id AND r.deleted_at IS NULL AND r.status != 'cancelled') AS last_event_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope NOT IN ('staff', 'coordination')
       AND l.leadership_type IN ('solo', 'partner')) AS roles_led,
  (SELECT COUNT(*) FROM role l WHERE l.person_id = p.id AND l.deleted_at IS NULL) AS roles_total,
  (SELECT MAX(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope NOT IN ('staff', 'coordination')) AS last_led_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope IN ('staff', 'coordination')) AS staff_roles,
  (SELECT COUNT(*) FROM volunteer v WHERE v.person_id = p.id AND v.deleted_at IS NULL) AS volunteer_count,
  EXISTS (SELECT 1 FROM membership m WHERE m.person_id = p.id AND m.deleted_at IS NULL
     AND (m.kind = 'life' OR m.ends_on >= date('now'))) AS member_now,
  (SELECT COUNT(*) FROM service s WHERE s.person_id = p.id AND s.deleted_at IS NULL
     AND (s.ended_on IS NULL OR s.ended_on >= date('now'))) AS serving_now,
  (SELECT COUNT(*) FROM donation d WHERE d.person_id = p.id AND d.deleted_at IS NULL) AS gift_count,
  COALESCE((SELECT t.rank FROM giving_tier t
     WHERE t.min_cents <= COALESCE((SELECT SUM(d.amount_cents) FROM donation d
       WHERE d.person_id = p.id AND d.deleted_at IS NULL), 0)
     ORDER BY t.min_cents DESC LIMIT 1), 0) AS giving_tier_rank,
  (SELECT MAX(o.contacted_on) FROM outreach o WHERE o.person_id = p.id AND o.deleted_at IS NULL) AS last_contacted_on,
  EXISTS (SELECT 1 FROM outreach o WHERE o.person_id = p.id AND o.deleted_at IS NULL
     AND o.status = 'do_not_contact') AS do_not_contact
FROM person p
WHERE p.deleted_at IS NULL AND p.erased_at IS NULL;
