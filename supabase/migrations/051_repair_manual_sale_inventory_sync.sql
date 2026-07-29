-- Migration: 051_repair_manual_sale_inventory_sync.sql
-- Data repair for the "manual sale inventory sync" regression.
--
-- Root cause (fixed in application code alongside this migration): after the
-- "FULL OPTIMIZATION" refactor, `createManualOrder` on the client inserted directly into
-- `orders` instead of calling the `create_manual_sale_order` RPC added in migration 047.
-- As a result, every manual sale order created during that window left its sold IMEI/serial
-- units marked 'in_stock' and never decremented the matching `inventory.quantity` — so sold
-- devices kept showing as available/in-stock in Inventory and IMEI Lookup.
--
-- This is a one-time, additive, idempotent repair. It does NOT delete or overwrite orders,
-- profit, invoices, or any other historical record:
--   - It only auto-repairs identifier-tracked (IMEI/serial) order lines, because
--     `inventory_identifiers.status` gives a reliable, verifiable signal that the sale was
--     never applied: an identifier that is still 'in_stock'/'reserved' while referenced by
--     an existing manual-sale order was definitely never marked sold.
--   - Safe to run more than once: once an identifier is repaired its status becomes 'sold',
--     so the WHERE guard makes subsequent runs a no-op for it.
--   - For each affected identifier, it mirrors exactly what `create_manual_sale_order` would
--     have done at order-creation time: decrement `inventory.quantity` by 1, scale
--     `inventory.purchase_price` proportionally, and mark the identifier sold (backdated to
--     the order's `created_at` so the audit trail reflects when the sale actually happened).
--   - Non-identifier (bulk-quantity, non-serialized) manual-sale lines are NOT auto-repaired
--     here — there is no reliable per-line signal to tell whether that decrement was already
--     applied, so guessing could double-decrement stock that was already correct. Those are
--     only reported via RAISE NOTICE for manual review.

DO $$
DECLARE
  v_order          RECORD;
  v_elem           jsonb;
  v_item_id        uuid;
  v_ident          uuid;
  v_inv_qty        integer;
  v_inv_pp         numeric;
  v_new_qty        integer;
  v_new_pp         numeric;
  v_locked         boolean;
  v_repaired_count integer := 0;
  v_flagged_count  integer := 0;
BEGIN
  FOR v_order IN
    SELECT id, company_id, items, created_at
    FROM public.orders
    WHERE COALESCE(is_manual_sale, false) = true
    ORDER BY created_at ASC
  LOOP
    FOR v_elem IN
      SELECT value FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
    LOOP
      v_item_id := NULLIF(trim(v_elem->'item'->>'id'), '')::uuid;
      v_ident    := NULLIF(trim(v_elem->>'inventoryIdentifierId'), '')::uuid;

      IF v_item_id IS NULL THEN
        CONTINUE;
      END IF;

      IF v_ident IS NULL THEN
        -- Non-identifier line: flag only, no reliable way to auto-detect a stale decrement.
        v_flagged_count := v_flagged_count + 1;
        CONTINUE;
      END IF;

      -- Reliable signal: identifier still in_stock/reserved while referenced by a real order
      -- means the sale from THIS order was never applied to it.
      SELECT true INTO v_locked
      FROM public.inventory_identifiers ii
      WHERE ii.id = v_ident
        AND ii.company_id = v_order.company_id
        AND ii.inventory_id = v_item_id
        AND ii.status IN ('in_stock', 'reserved')
      FOR UPDATE OF ii;

      IF v_locked IS NOT TRUE THEN
        CONTINUE; -- already sold (correctly applied, or already repaired) — skip
      END IF;

      SELECT i.quantity, i.purchase_price
      INTO   v_inv_qty, v_inv_pp
      FROM   public.inventory i
      WHERE  i.id = v_item_id
        AND  i.company_id = v_order.company_id
      FOR UPDATE;

      IF NOT FOUND OR v_inv_qty IS NULL OR v_inv_qty <= 0 THEN
        RAISE NOTICE 'Skipping repair for identifier % (order %): inventory row missing or quantity already 0', v_ident, v_order.id;
        CONTINUE;
      END IF;

      v_new_qty := v_inv_qty - 1;
      IF v_inv_pp IS NOT NULL AND v_inv_qty > 0 THEN
        v_new_pp := ROUND((v_inv_pp / v_inv_qty::numeric) * v_new_qty::numeric, 2);
      ELSE
        v_new_pp := v_inv_pp;
      END IF;

      UPDATE public.inventory i
      SET quantity       = v_new_qty,
          purchase_price = v_new_pp,
          last_updated   = 'Just now',
          updated_at     = NOW()
      WHERE i.id = v_item_id
        AND i.company_id = v_order.company_id;

      UPDATE public.inventory_identifiers ii
      SET status     = 'sold',
          sold_at    = v_order.created_at,
          updated_at = NOW()
      WHERE ii.id = v_ident
        AND ii.company_id = v_order.company_id
        AND ii.status IN ('in_stock', 'reserved');

      v_repaired_count := v_repaired_count + 1;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'Manual sale inventory repair: % identifier(s) repaired, % non-identifier line(s) flagged for manual review', v_repaired_count, v_flagged_count;
END;
$$;
