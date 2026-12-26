UPDATE "comments" SET "parent_id" = NULL WHERE "parent_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "comments" AS "parent" WHERE "parent"."id" = "comments"."parent_id");--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "albums_visible_order_idx" ON "albums" USING btree ("visible","order");--> statement-breakpoint
CREATE INDEX "photos_taken_idx" ON "photos" USING btree ("taken_at");--> statement-breakpoint
CREATE INDEX "comments_user_created_idx" ON "comments" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "comments_status_created_idx" ON "comments" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "friend_links_status_order_idx" ON "friend_links" USING btree ("status","order");--> statement-breakpoint
CREATE INDEX "social_links_visible_order_idx" ON "social_links" USING btree ("visible","order");--> statement-breakpoint
CREATE INDEX "posts_updated_idx" ON "posts" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "posts_to_tags_tag_idx" ON "posts_to_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "email_codes_expires_idx" ON "email_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "videos_visible_order_idx" ON "videos" USING btree ("visible","order");