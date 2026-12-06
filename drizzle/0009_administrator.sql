ALTER TABLE `user` ADD `is_admin` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- The first account is the administrator: until now an installation had one account, the oldest
-- (by created_at, then id). On an empty database no row matches and nothing changes.
UPDATE `user` SET `is_admin` = true
WHERE `id` = (SELECT `id` FROM `user` ORDER BY `created_at`, `id` LIMIT 1);
