ALTER TABLE "bill" ADD COLUMN "default_account_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "bill" ADD CONSTRAINT "bill_default_account_id_payment_account_id_fk" FOREIGN KEY ("default_account_id") REFERENCES "public"."payment_account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_account_id_payment_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bill_default_account_id_idx" ON "bill" USING btree ("default_account_id");--> statement-breakpoint
CREATE INDEX "payment_account_id_idx" ON "payment" USING btree ("account_id");--> statement-breakpoint
-- A payment's account is part of the record, so voiding is still the only change allowed.
CREATE OR REPLACE FUNCTION refuse_payment_change() RETURNS trigger AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'A payment can''t be deleted. Void it instead.';
	END IF;
	IF OLD."voided_at" IS NOT NULL
		OR NEW."voided_at" IS NULL
		OR (NEW."occurrence_id", NEW."space_id", NEW."paid_on", NEW."amount_cents", NEW."paid_by",
			NEW."account_id", NEW."source", NEW."confirmation", NEW."notes", NEW."created_at")
			IS DISTINCT FROM
			(OLD."occurrence_id", OLD."space_id", OLD."paid_on", OLD."amount_cents", OLD."paid_by",
			OLD."account_id", OLD."source", OLD."confirmation", OLD."notes", OLD."created_at")
	THEN
		RAISE EXCEPTION 'A payment can only be voided, once.';
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
-- An account is its owner's, so a bill or payment can only use one in its own space.
CREATE FUNCTION check_account_in_space() RETURNS trigger AS $$
DECLARE
	-- The column to check, named by the trigger.
	chosen uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
	IF chosen IS NULL OR EXISTS (
		SELECT 1 FROM "payment_account" a WHERE a."id" = chosen AND a."space_id" = NEW."space_id"
	) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'That account belongs to another space.' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER bill_account_in_space BEFORE INSERT OR UPDATE OF "default_account_id", "space_id" ON "bill"
	FOR EACH ROW EXECUTE FUNCTION check_account_in_space('default_account_id');--> statement-breakpoint
CREATE TRIGGER payment_account_in_space BEFORE INSERT ON "payment"
	FOR EACH ROW EXECUTE FUNCTION check_account_in_space('account_id');
