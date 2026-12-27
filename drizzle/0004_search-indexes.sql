DROP INDEX `chunks_hash`;--> statement-breakpoint
CREATE INDEX `chunks_hash` ON `chunks` (`hash`,`document_id`);--> statement-breakpoint
DROP INDEX `jobs_queue`;--> statement-breakpoint
CREATE INDEX `jobs_queue` ON `jobs` (`status`,`kind`,"priority" desc,`id`);