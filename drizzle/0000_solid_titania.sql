CREATE TABLE `letters` (
	`id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`emotion` text NOT NULL,
	`sticker` text NOT NULL,
	`city_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `letters_created_at_idx` ON `letters` (`created_at`);