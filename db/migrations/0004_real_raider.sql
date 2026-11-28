DROP INDEX "dispatch_one_active_shipment";--> statement-breakpoint
DROP INDEX "dispatch_one_active_driver";--> statement-breakpoint
DROP INDEX "dispatch_one_active_vehicle";--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_one_active_shipment" ON "dispatch_assignments" USING btree ("shipment_id") WHERE "dispatch_assignments"."status" IN ('pending', 'assigned', 'accepted', 'in_progress');--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_one_active_driver" ON "dispatch_assignments" USING btree ("driver_profile_id") WHERE "dispatch_assignments"."status" IN ('pending', 'assigned', 'accepted', 'in_progress');--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_one_active_vehicle" ON "dispatch_assignments" USING btree ("vehicle_id") WHERE "dispatch_assignments"."status" IN ('pending', 'assigned', 'accepted', 'in_progress');