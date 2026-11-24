-- A recipient can receive calendars from more than one sender.
ALTER TABLE digixmas.gifts DROP CONSTRAINT gifts_recipient_email_key;
