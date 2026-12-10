# Behind a reverse proxy

[← Documentation](README.md)

Put Coffee Nerd behind https to install it on your phone's home screen and use it offline: browsers
only allow both on a secure address.

Point your proxy to port 3000 and forward `X-Forwarded-Proto`, so the sign-in cookie is marked
secure. If the proxy changes the host name, forward `X-Forwarded-Host` too, or forms are refused.

## The browser's address

Wrong passwords are limited per account name (5 in 15 minutes) and per address (20). Behind a proxy
every request comes from the proxy's address, so the second limit is shared by everyone unless you
tell the app where the browser's address is. Set this on the container's `environment:`:

```yaml
ADDRESS_HEADER: X-Forwarded-For   # the header your proxy sets; never together with TRUSTED_HEADER
XFF_DEPTH: 1                      # how many proxies are in front of the app
```

Do this only if the app is reachable through the proxy alone (anyone else could send the header),
and not with a forward-auth proxy ([single sign-on](single-sign-on.md#a-forward-auth-proxy)): that
one is trusted by the address the connection comes from, so the app refuses to start with both set,
and the address limit is then the proxy's.
