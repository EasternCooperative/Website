-- Evening programs and sings as a fourth kind of activity, worth more than an activity and less
-- than a class (the weights live in staffing.ts). activity.scope gains 'program', swapped the
-- same way as in 0018 (views dropped, column renamed, added, copied, dropped).
-- Existing activities keep their scope; reassign evening programs and sings in the Activities tab.
-- For the journey funnel a program counts as an activity (first_activity_year, activities_led).
-- Not rerunnable: ADD COLUMN fails on a second run. Back up and take a bookmark first.

DROP VIEW person_journey;
DROP VIEW person_engagement;

ALTER TABLE activity RENAME COLUMN scope TO scope_old;
ALTER TABLE activity ADD COLUMN scope TEXT NOT NULL DEFAULT 'class'
  CHECK (scope IN ('class', 'program', 'activity', 'staff'));
UPDATE activity SET scope = scope_old;
ALTER TABLE activity DROP COLUMN scope_old;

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
        AND (l.leadership_type = 'assisting' OR a.scope = 'staff'))) AS first_volunteer_year,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope IN ('activity', 'program')) AS first_activity_year,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'class') AS first_class_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope IN ('activity', 'program')) AS activities_led,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'class') AS classes_led,
  (SELECT MIN(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'staff') AS first_staff_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND l.leadership_type IN ('solo', 'partner')
       AND a.scope = 'staff') AS staff_led,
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
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope != 'staff'
       AND l.leadership_type IN ('solo', 'partner')) AS roles_led,
  (SELECT COUNT(*) FROM role l WHERE l.person_id = p.id AND l.deleted_at IS NULL) AS roles_total,
  (SELECT MAX(e.year) FROM role l JOIN event e ON e.id = l.event_id JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope != 'staff') AS last_led_year,
  (SELECT COUNT(*) FROM role l JOIN activity a ON a.id = l.activity_id
     WHERE l.person_id = p.id AND l.deleted_at IS NULL AND a.scope = 'staff') AS staff_roles,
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
