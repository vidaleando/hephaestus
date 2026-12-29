-- Targets set on the progress charts: estimated 1RM per main lift, heaviest weight per exercise,
-- and body weight. Keys are "lift:<lift>", "exercise:<name in lower case>" or "body"; values in kg.
alter table public.training_maxes
  add column goals jsonb not null default '{}'::jsonb
  check (jsonb_typeof(goals) = 'object' and octet_length(goals::text) <= 8000);
