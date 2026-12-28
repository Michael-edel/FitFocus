-- Bound new support writes while retaining existing tickets and messages.
CREATE INDEX idx_support_feedback_user_created ON support_feedback(user_id, created_at);
CREATE INDEX idx_support_messages_author_created ON support_feedback_messages(author_user_id, created_at)
  WHERE author_role = 'user';

CREATE TRIGGER support_user_ticket_limits_insert
BEFORE INSERT ON support_feedback
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM support_feedback WHERE user_id=NEW.user_id LIMIT 1 OFFSET 119)
    OR EXISTS (SELECT 1 FROM support_feedback WHERE user_id=NEW.user_id AND created_at >= NEW.created_at - 86400000 LIMIT 1 OFFSET 3)
    THEN RAISE(ABORT, 'SUPPORT_STORAGE_LIMIT') END;
END;

CREATE TRIGGER support_user_message_limits_insert
BEFORE INSERT ON support_feedback_messages
WHEN NEW.author_role='user'
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM support_feedback_messages
    WHERE ticket_id=NEW.ticket_id AND author_role='user' LIMIT 1 OFFSET 24)
    OR EXISTS (SELECT 1 FROM support_feedback_messages WHERE author_user_id=NEW.author_user_id
      AND author_role='user' AND created_at >= NEW.created_at - 86400000 LIMIT 1 OFFSET 9)
    THEN RAISE(ABORT, 'SUPPORT_STORAGE_LIMIT') END;
END;
