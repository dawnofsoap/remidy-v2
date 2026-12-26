CREATE TABLE "payment_account" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"space_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text,
	"institution" text,
	"last_four" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_account" ADD CONSTRAINT "payment_account_space_id_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."space"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_account_space_id_name_unique" ON "payment_account" USING btree ("space_id",lower("name"));--> statement-breakpoint
ALTER TABLE "payment_account" ADD CONSTRAINT "payment_account_kind_check"
	CHECK ("kind" IN ('checking', 'savings', 'credit_card', 'cash', 'other'));--> statement-breakpoint
-- Only the last four digits, ever: a longer number can't be stored by mistake.
ALTER TABLE "payment_account" ADD CONSTRAINT "payment_account_last_four_check"
	CHECK ("last_four" ~ '^[0-9]{4}$');--> statement-breakpoint
-- An account belongs to a person, so it lives in a personal space, never a household's.
CREATE FUNCTION check_payment_account_space() RETURNS trigger AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM "space" s WHERE s."id" = NEW."space_id" AND s."kind" = 'personal') THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'A payment account belongs to a personal space.' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER payment_account_in_personal_space BEFORE INSERT OR UPDATE OF "space_id" ON "payment_account"
	FOR EACH ROW EXECUTE FUNCTION check_payment_account_space();
