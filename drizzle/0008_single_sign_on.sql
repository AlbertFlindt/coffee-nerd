ALTER TABLE `user` ADD `oidc_subject` text;--> statement-breakpoint
ALTER TABLE `user` ADD `proxy_user` text;--> statement-breakpoint
CREATE UNIQUE INDEX `user_oidc_subject_unique` ON `user` (`oidc_subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_proxy_user_unique` ON `user` (`proxy_user`);