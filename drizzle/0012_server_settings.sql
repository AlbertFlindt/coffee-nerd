-- Settings for the whole server, changed in Administration (docs/SPEC.md §3, `server_settings`): one
-- row, made here, so the app and scripts/reset-password.mjs only ever update it.
CREATE TABLE `server_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`password_sign_in` integer DEFAULT true NOT NULL,
	`sso_makes_accounts` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "server_settings_one_row" CHECK("server_settings"."id" = 1)
);
--> statement-breakpoint
INSERT INTO `server_settings` (`id`, `password_sign_in`, `sso_makes_accounts`, `updated_at`) VALUES (1, 1, 0, CAST(unixepoch('subsec') * 1000 AS integer));
