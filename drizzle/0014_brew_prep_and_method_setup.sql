CREATE TABLE `method_setup` (
	`user_id` text NOT NULL,
	`method` text NOT NULL,
	`brewer_id` text NOT NULL,
	`grinder_id` text NOT NULL,
	`holder_id` text,
	`routine_id` text,
	`grind` integer NOT NULL,
	`dose` integer NOT NULL,
	`features` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `method`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brewer_id`) REFERENCES `gear`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`grinder_id`) REFERENCES `gear`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`holder_id`) REFERENCES `gear`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`routine_id`) REFERENCES `routine`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `routine` ADD `methods` text DEFAULT '["espresso"]' NOT NULL;