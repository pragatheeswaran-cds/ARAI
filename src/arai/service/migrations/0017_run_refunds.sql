-- ARAI metadata schema, version 17: a run's refund totals, kept with the run. They were added up from the run's return
-- lines the first time the run was listed after each start of the API, one scan of run_timeline per run, which made the
-- first list of runs take minutes on a small machine. The value is {"totals": ...}, where totals is what the Run of the
-- contract shows as refunds (null for a run scored before return-line statuses were stored). NULL in the column means
-- not added up yet: the worker fills it when the run succeeds and, for earlier runs, while it is idle.

ALTER TABLE runs ADD COLUMN refunds JSONB;
