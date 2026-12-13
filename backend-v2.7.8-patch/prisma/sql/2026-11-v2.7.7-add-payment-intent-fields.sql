-- ════════════════════════════════════════════════════════════════════
-- prisma/sql/2026-11-v2.7.7-add-payment-intent-fields.sql
-- v2.7.7 — Payment Intent V3 (Moyasar) — additive, safe migration.
--
-- Adds four NULLABLE columns to "TopUpOrder" so a wallet topup can be linked
-- to a Moyasar Payment Intent created server-side (POST /v1/payment_intents)
-- and fulfilled client-side by Frontend V3 via the Moyasar SDK + client_secret.
--
-- Safety contract (matches the repo's MIGRATION.sql policy):
--   • ADDITIVE ONLY — no column drops, no type changes, no data resets.
--   • Idempotent — uses ADD COLUMN IF NOT EXISTS / CREATE ... IF NOT EXISTS.
--   • All new columns are NULLABLE → existing rows (bank transfers, legacy
--     card topups, historical records) are completely unaffected.
--   • The partial-style unique index on paymentIntentId allows multiple NULLs
--     (old rows) while enforcing uniqueness on intent-linked topups.
--
-- Compatible with BOTH engines the project ships:
--   • PostgreSQL (schema.postgres.prisma) — ALTER TABLE ADD COLUMN IF NOT EXISTS
--     is supported on PG 9.6+; unique index allows multiple NULLs by default.
--   • SQLite (schema.prisma, db/custom.db) — ADD COLUMN IF NOT EXISTS is
--     supported on SQLite 3.35+; unique index allows multiple NULLs.
--
-- Run order:
--   1. Apply this SQL (psql -f ...  OR  sqlite3 db/custom.db < ...).
--   2. Run `npx prisma generate` so the Prisma Client picks up the new fields.
--   (Do NOT run `prisma migrate reset` — it wipes data. `prisma db push` is an
--    alternative that diffs schema.prisma against the DB, but this SQL file is
--    the explicit, reviewable path for production.)
-- ════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. Add the four Payment Intent columns (all nullable) ──
ALTER TABLE "TopUpOrder" ADD COLUMN IF NOT EXISTS "paymentIntentId" TEXT;
ALTER TABLE "TopUpOrder" ADD COLUMN IF NOT EXISTS "clientSecret"    TEXT;
ALTER TABLE "TopUpOrder" ADD COLUMN IF NOT EXISTS "intentStatus"    TEXT;
ALTER TABLE "TopUpOrder" ADD COLUMN IF NOT EXISTS "intentExpiresAt" TIMESTAMP(3);

-- ── 2. Unique index on paymentIntentId ──
-- Mirrors the `@unique` directive added to TopUpOrder.paymentIntentId in
-- schema.prisma / schema.postgres.prisma. Prisma's scalar @unique naming
-- convention is `<Model>_<field>_key`, so the index name MUST match exactly
-- or `prisma db push` / `prisma migrate` will report a drift.
-- A unique index on a nullable column allows multiple NULLs in both Postgres
-- and SQLite, so legacy rows (paymentIntentId IS NULL) coexist fine.
CREATE UNIQUE INDEX IF NOT EXISTS "TopUpOrder_paymentIntentId_key"
  ON "TopUpOrder" ("paymentIntentId");

COMMIT;

-- ── Verification (optional, run manually to confirm) ──
-- PostgreSQL:
--   \d "TopUpOrder"
-- SQLite:
--   PRAGMA table_info("TopUpOrder");
--   PRAGMA index_list("TopUpOrder");
-- Expected: paymentIntentId / clientSecret / intentStatus / intentExpiresAt
-- columns present; TopUpOrder_paymentIntentId_key unique index present.
