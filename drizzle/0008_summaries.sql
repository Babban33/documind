CREATE TABLE `summary_notes` (
	`key` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`target_id` integer NOT NULL,
	`text` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `summary_notes_target` ON `summary_notes` (`scope`,`target_id`);--> statement-breakpoint
ALTER TABLE `summaries` ADD `citations` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `summaries` ADD `from_version` integer;--> statement-breakpoint
ALTER TABLE `summaries` ADD `is_sampled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `summaries` ADD `read_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `summaries` ADD `is_cut` integer DEFAULT false NOT NULL;