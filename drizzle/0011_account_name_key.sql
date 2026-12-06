-- Account names are unique ignoring case, in the database too (docs/SPEC.md §3, `user`). The key is
-- computed in app code (auth/account-name.js: NFC, trimmed, lowercased), which SQLite's ASCII-only
-- lower() cannot match for names such as "Åse": rows are given lower(trim(name)) here, and
-- openDatabase sets the exact key right after migrating. Accounts already had names unique ignoring
-- case, so these provisional keys cannot collide. The default only fills existing rows; every insert
-- sets the key.
ALTER TABLE `user` ADD `name_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `user` SET `name_key` = lower(trim(`name`));--> statement-breakpoint
CREATE UNIQUE INDEX `user_name_key_unique` ON `user` (`name_key`);
