-- Rest times between sets, in seconds, timed with the stopwatch on each exercise.
alter table public.entries
  add column rest_seconds integer[]
  check (cardinality(rest_seconds) <= 50 and 0 <= all (rest_seconds) and 86400 > all (rest_seconds));
