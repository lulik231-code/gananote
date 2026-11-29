-- Adds an AI-assigned sentiment to each observation, used by the first-grade readiness view.
-- Additive and nullable: existing rows keep working and are rated on demand.
ALTER TABLE public.pedagogical_logs
  ADD COLUMN IF NOT EXISTS sentiment text
  CHECK (sentiment IN ('positive', 'neutral', 'concern'));

COMMENT ON COLUMN public.pedagogical_logs.sentiment IS
  'AI-assigned tone of the observation: positive, neutral or concern. NULL = not rated yet.';
