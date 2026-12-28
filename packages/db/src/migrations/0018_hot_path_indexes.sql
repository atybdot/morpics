CREATE INDEX "member_organization_id_role_idx" ON "member" USING btree ("organization_id","role");--> statement-breakpoint
CREATE INDEX "member_user_id_created_at_idx" ON "member" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "session_user_id_created_at_idx" ON "session" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "images_bucket_status_created_at_idx" ON "images" USING btree ("bucket_slug","status","created_at");--> statement-breakpoint
CREATE INDEX "usage_user_id_idx" ON "usage" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transformation_image_id_idx" ON "transformation" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "transformation_cache_lookup_idx" ON "transformation" USING btree ("bucket_slug","img_key","transformation_query");