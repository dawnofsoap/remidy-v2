-- Auto-pay on a bill that varies with no usual amount is recorded as $0, so its due date closes.
-- Every other payment must still be more than $0.
ALTER TABLE "payment" DROP CONSTRAINT "payment_amount_positive";--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive"
	CHECK ("amount_cents" > 0 OR ("source" = 'autopay' AND "amount_cents" = 0));
