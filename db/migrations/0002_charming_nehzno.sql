CREATE TABLE "post_covers" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"url" varchar(500) NOT NULL,
	"width" integer,
	"height" integer,
	"order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "post_covers" ADD CONSTRAINT "post_covers_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_covers_post_idx" ON "post_covers" USING btree ("post_id","order");