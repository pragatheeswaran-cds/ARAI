-- ARAI metadata schema, version 18: a run's review set against the previous snapshot's, kept with the run. Every list
-- of runs read both runs' rows of run_customers again for each run (about 28 MB a run from disk on the VM), so the list
-- took 20 seconds or more whenever those pages were not in memory. The value is {"previous_run_id", "repeat", "new",
-- "left", "queued"}: the counts of the contract's previous_snapshot and the run's review set, from which the two counts
-- that depend on reviews (confirmed_before, cleared_before) are still worked out at each request. previous_run_id is null
-- on a world's first scored snapshot. The value is worked out again when the previous snapshot's reference run changes.
-- NULL in the column means not worked out yet: the worker fills it when the run succeeds and, for earlier runs, while it
-- is idle.

ALTER TABLE runs ADD COLUMN comparison JSONB;
