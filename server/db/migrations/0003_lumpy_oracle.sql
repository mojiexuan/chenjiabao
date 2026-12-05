CREATE TABLE "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" varchar(300),
	"url" varchar(500) NOT NULL,
	"repo_url" varchar(500),
	"cover_image" varchar(500),
	"tech_stack" varchar(200),
	"year" integer,
	"featured" boolean DEFAULT false NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "projects_visible_order_idx" ON "projects" USING btree ("visible","order");--> statement-breakpoint
-- 0000 里手写过这条，但当时快照没记上；这里补进快照，IF NOT EXISTS 保证已有库上不报错
CREATE UNIQUE INDEX IF NOT EXISTS "users_single_super_admin_idx" ON "users" USING btree ((1)) WHERE "users"."role" = 'super_admin';