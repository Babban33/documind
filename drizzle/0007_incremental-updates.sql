CREATE TABLE `skipped_files` (
	`source_path` text PRIMARY KEY NOT NULL,
	`size` integer,
	`modified_at` real,
	`same_as` integer,
	`removed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`same_as`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `skipped_files_same_as` ON `skipped_files` (`same_as`);--> statement-breakpoint
ALTER TABLE `segments` ADD `picture_hash` text;