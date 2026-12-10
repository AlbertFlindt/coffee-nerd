# Accounts and passwords

[← Documentation](README.md)

## More accounts

The first account is the administrator. In Settings › **Accounts and backup**, **Add an account**
takes a name and shows a one-time password once: give it to that person. They sign in with it and
choose their own password.

Every journal stays private: no account sees another's, the administrator's included.

## Passwords

Everyone changes their own in Settings › **Change password** (it asks for the current one).

Someone who forgot theirs: the administrator taps their account in Administration › **Give a
one-time password**, which signs out their devices. They sign in with it and choose a new one.

## A lockout

For the administrator's own password, or when nobody can sign in, run this on the server:

```sh
docker compose exec coffee-nerd node scripts/reset-password.mjs
```

It sets a new password for the administrator, signs out its devices, revokes its API token and turns
password sign-in back on if [single sign-on](single-sign-on.md) had turned it off. It can also reset
another account (`… reset-password.mjs Bea`) when no administrator can sign in.

## Start over

Stop the app and delete its `data` volume (`docker volume rm coffee-nerd_data`). This deletes every
journal: [download a backup](backup-and-restore.md) first if you may want it back.
