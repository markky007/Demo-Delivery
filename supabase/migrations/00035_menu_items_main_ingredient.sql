-- The owner UI saves menu_items.main_ingredient (explicit ingredient override used by the
-- ingredient stock tab), but no earlier migration created the column.
ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS main_ingredient TEXT;
