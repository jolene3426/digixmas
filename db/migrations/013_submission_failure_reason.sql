-- Distinguish voluntary terminal closure from expiration without retaining gift contents.
ALTER TABLE digixmas.submissions ADD COLUMN failure_reason text CHECK (failure_reason IS NULL OR failure_reason IN ('submission-expired', 'submission-closed'));
