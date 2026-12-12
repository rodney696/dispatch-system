# Branding, domain and HTTPS

The administrator can open **Settings** inside the application to change the product name, subtitle, primary colour and logo. Supported logo formats are PNG, JPEG and WebP, up to 1 MiB. Branding is stored in PostgreSQL and appears on the sign-in screen and in the workspace.

## Connect a domain

1. Create an A record at the DNS provider pointing the chosen hostname to the server's public IPv4 address.
2. Allow inbound TCP ports 80 and 443 in the server firewall and hosting-provider firewall. UDP 443 is recommended for HTTP/3.
3. Sign in as an administrator, open **Settings**, enter the hostname (without scheme or path), and save.
4. Caddy reloads its configuration and obtains/renews the HTTPS certificate automatically.

Until a domain is configured, the application remains available over HTTP by server IP. Do not configure a hostname before its DNS record points to this server. Certificate issuance depends on DNS propagation and public reachability of ports 80/443.

The Caddy admin API listens only on the private Docker network and is not published to the host. Domain settings are administrator-only and require a valid CSRF token.
