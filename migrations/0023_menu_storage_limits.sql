-- Add write limits without deleting or rewriting existing menu history.
CREATE TRIGGER personal_menu_projection_limits_insert
BEFORE INSERT ON personal_menu_projections
BEGIN
  SELECT CASE WHEN (length(CAST(NEW.items_json AS BLOB)) > 65536 OR CASE WHEN json_valid(NEW.items_json) THEN json_array_length(NEW.items_json) ELSE 0 END > 500)
    AND NOT EXISTS (SELECT 1 FROM personal_menu_projections WHERE user_id=NEW.user_id
      AND week_start=NEW.week_start AND items_json=NEW.items_json)
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM personal_menu_projections WHERE user_id=NEW.user_id AND week_start=NEW.week_start)
    AND EXISTS (SELECT 1 FROM personal_menu_projections WHERE user_id=NEW.user_id LIMIT 1 OFFSET 259)
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
END;

CREATE TRIGGER personal_menu_projection_limits_update
BEFORE UPDATE OF items_json ON personal_menu_projections
WHEN NEW.items_json <> OLD.items_json
BEGIN
  SELECT CASE WHEN length(CAST(NEW.items_json AS BLOB)) > 65536 OR CASE WHEN json_valid(NEW.items_json) THEN json_array_length(NEW.items_json) ELSE 0 END > 500
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
END;

CREATE TRIGGER family_menu_generation_limits_insert
BEFORE INSERT ON family_menu_generations
BEGIN
  SELECT CASE WHEN length(CAST(NEW.menu_json AS BLOB)) > 131072
    AND NOT EXISTS (SELECT 1 FROM family_menu_generations WHERE family_id=NEW.family_id
      AND week_start=NEW.week_start AND menu_json=NEW.menu_json)
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM family_menu_generations WHERE family_id=NEW.family_id AND week_start=NEW.week_start)
    AND (EXISTS (SELECT 1 FROM family_menu_generations WHERE family_id=NEW.family_id LIMIT 1 OFFSET 259)
      OR EXISTS (SELECT 1 FROM family_menu_generations WHERE created_by_user_id=NEW.created_by_user_id LIMIT 1 OFFSET 519))
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
END;

CREATE TRIGGER family_menu_generation_limits_update
BEFORE UPDATE OF menu_json, created_by_user_id ON family_menu_generations
BEGIN
  SELECT CASE WHEN NEW.menu_json <> OLD.menu_json AND length(CAST(NEW.menu_json AS BLOB)) > 131072
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
  SELECT CASE WHEN NEW.created_by_user_id <> OLD.created_by_user_id
    AND EXISTS (SELECT 1 FROM family_menu_generations WHERE created_by_user_id=NEW.created_by_user_id LIMIT 1 OFFSET 519)
    THEN RAISE(ABORT, 'MENU_STORAGE_LIMIT') END;
END;
