CREATE TABLE `comparisons` (
	`key` text PRIMARY KEY NOT NULL,
	`rows` text NOT NULL,
	`versions` text NOT NULL,
	`rejected` integer NOT NULL,
	`model_name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `document_analyses` (
	`document_id` integer PRIMARY KEY NOT NULL,
	`version_id` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`names_read` integer DEFAULT 0 NOT NULL,
	`has_names` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `document_terms` (
	`term` text NOT NULL,
	`document_id` integer NOT NULL,
	`label` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`term`, `document_id`),
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `document_terms_document` ON `document_terms` (`document_id`);--> statement-breakpoint
CREATE TABLE `fingerprints` (
	`hash` integer NOT NULL,
	`document_id` integer NOT NULL,
	PRIMARY KEY(`hash`, `document_id`),
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `fingerprints_document` ON `fingerprints` (`document_id`);--> statement-breakpoint
CREATE TABLE `shared_texts` (
	`first_id` integer NOT NULL,
	`second_id` integer NOT NULL,
	`words` integer NOT NULL,
	`first_share` real NOT NULL,
	`second_share` real NOT NULL,
	PRIMARY KEY(`first_id`, `second_id`),
	FOREIGN KEY (`first_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`second_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `shared_texts_second` ON `shared_texts` (`second_id`);--> statement-breakpoint
DROP TABLE `entities`;--> statement-breakpoint
CREATE TABLE `entities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version_id` integer NOT NULL,
	`document_id` integer NOT NULL,
	`chunk_id` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text,
	`value` text NOT NULL,
	`key` text NOT NULL,
	FOREIGN KEY (`version_id`) REFERENCES `document_versions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chunk_id`) REFERENCES `chunks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `entities_version` ON `entities` (`version_id`);--> statement-breakpoint
CREATE INDEX `entities_chunk` ON `entities` (`chunk_id`);--> statement-breakpoint
CREATE INDEX `entities_document` ON `entities` (`document_id`,`kind`);--> statement-breakpoint
CREATE INDEX `entities_key` ON `entities` (`kind`,`key`,`document_id`);