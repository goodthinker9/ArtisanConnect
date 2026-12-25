-- 025_notifications_foundation.sql
-- Additive in-app notification foundation for ArtisanConnect.
-- Stores personal notifications for customer, artisan, and admin accounts.
-- No event triggers are added here; notification creation on domain events
-- belongs to a later phase.

-- =========================================================
-- 1. NOTIFICATIONS TABLE
-- =========================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL
    CHECK (
      notification_type IN (
        'new_order',
        'order_status_changed',
        'payment_succeeded',
        'payment_failed',
        'fulfillment_accepted',
        'fulfillment_preparing',
        'fulfillment_ready_for_shipment',
        'fulfillment_rejected',
        'fulfillment_cancelled',
        'product_approved',
        'product_rejected',
        'artisan_verified',
        'artisan_rejected',
        'artisan_suspended',
        'system'
      )
    ),
  title TEXT NOT NULL
    CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  body TEXT NOT NULL
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  related_entity_type TEXT
    CHECK (
      related_entity_type IS NULL
      OR related_entity_type IN (
        'order',
        'payment',
        'order_item',
        'product',
        'artisan_profile',
        'delivery',
        'system'
      )
    ),
  related_entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_notifications_related_entity_pair
    CHECK (
      (related_entity_type IS NULL AND related_entity_id IS NULL)
      OR (related_entity_type IS NOT NULL AND related_entity_id IS NOT NULL)
    )
);

-- =========================================================
-- 2. INDEXES
-- =========================================================

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications (recipient_user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_related_entity
  ON public.notifications (related_entity_type, related_entity_id)
  WHERE related_entity_id IS NOT NULL;

-- =========================================================
-- 3. ROW-LEVEL SECURITY
-- =========================================================

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Recipients read only their own notifications.
-- Admins do not get automatic read access to other users' notifications.
-- Trusted backend queries use the established server-side access pattern
-- (service_role / postgres / supabase_admin), which bypasses RLS.
DROP POLICY IF EXISTS notifications_select_own_or_admin ON public.notifications;
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT
  USING (recipient_user_id = auth.uid());

-- No INSERT policy for authenticated/anon users: only trusted backend actors
-- (postgres / service_role / supabase_admin) can create notifications.
-- Ordinary users and admins cannot insert directly.

-- Recipients may mark only their own unread notifications as read.
-- Content, recipient, and read-state rules are enforced by the trigger below.
DROP POLICY IF EXISTS notifications_update_own_read ON public.notifications;
CREATE POLICY notifications_update_own_read ON public.notifications
  FOR UPDATE
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- No DELETE policy: ordinary users and admins cannot delete notifications.
-- Backend/database maintenance uses the established trusted access pattern
-- (service_role bypasses RLS; postgres/supabase_admin are trusted roles).

-- =========================================================
-- 4. IMMUTABLE-FIELD AND READ-STATE PROTECTION TRIGGER
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_notification_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Only established trusted database/backend execution roles bypass protection.
  -- Authenticated admins are intentionally excluded (they are not trusted here).
  IF NOT (
        current_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.role(), '') = 'service_role'
      ) THEN
    -- Immutable fields: content, recipient, identity, creation time.
    IF NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.related_entity_type IS DISTINCT FROM OLD.related_entity_type
       OR NEW.related_entity_id IS DISTINCT FROM OLD.related_entity_id
       OR NEW.metadata IS DISTINCT FROM OLD.metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.id IS DISTINCT FROM OLD.id
    THEN
      RAISE EXCEPTION 'Notification content, recipient, and created_at cannot be modified';
    END IF;

    -- Read-state transition rules for ordinary users:
    --   * unread (read_at IS NULL) may become read (read_at <= now())
    --   * already read cannot be reset to unread or changed
    --   * arbitrary future read timestamps are not allowed
    IF OLD.read_at IS NOT NULL THEN
      IF NEW.read_at IS DISTINCT FROM OLD.read_at THEN
        RAISE EXCEPTION 'read_at cannot be changed once a notification has been read';
      END IF;
    ELSE
      IF NEW.read_at IS NOT NULL AND NEW.read_at > now() THEN
        RAISE EXCEPTION 'read_at cannot be set to a future timestamp';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_notification_fields ON public.notifications;
CREATE TRIGGER trg_protect_notification_fields
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_notification_fields();

-- =========================================================
-- 5. GRANTS (least privilege)
-- =========================================================

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO service_role;
GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;