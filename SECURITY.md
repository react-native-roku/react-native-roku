# Reporting a security issue

Please [report privately through GitHub](https://github.com/react-native-roku/react-native-roku/security/advisories/new).
Include the affected version, build tool, impact and a small example using
dummy data. Keep device addresses, passwords, tokens, logs, channel ZIPs and
source maps out of public issues. If private reporting is unavailable, ask
the maintainers for a private channel without disclosing the issue.

## Upgrading from 0.88.2

Review old bundles, preview output, source maps and generated files privately
for unintended config values. Revoke and replace any exposed secrets.
Treat Expo extra and every selected environment variable as public.

SecureStore used one default namespace even when a service was specified.
Avoid reusing keys across services. Check ownership before migrating default
records and reauthenticate when ownership is uncertain. Named services and
access groups now fail on read, write and delete. Default keys are unchanged.
