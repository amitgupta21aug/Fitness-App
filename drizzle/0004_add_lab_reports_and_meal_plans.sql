CREATE TABLE `lab_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`report_date` text,
	`blob_key` text,
	`mime_type` text,
	`file_name` text,
	`summary` text,
	`markers_json` text,
	`key_findings_json` text,
	`concerns_json` text,
	`raw_text` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `meal_plans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lab_report_id` integer,
	`diet_preference` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`plan_json` text NOT NULL,
	`created_at` integer NOT NULL
);
