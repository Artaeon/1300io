# Security policy

## Report privately

Please keep security issues out of public issues, discussions and pull requests. Use [GitHub private reporting](https://github.com/Artaeon/1300io/security/advisories/new) when available. Otherwise send a short initial report to `security@stoicera.com` with the subject `1300.io security report`.

Include the affected version or commit, the observed behavior, its impact and a minimal reproduction with fictional data. Test only on an isolated installation you control. Do not send live credentials, reset links, session cookies, database dumps, customer information, real property photos or full logs.

For an incident involving a particular installation, notify that installation's operator through its own private channel. The project maintainers cannot access or administer self-hosted systems.

## Supported code and disclosure

The current `main` branch is the primary target for fixes. Older versions receive best-effort support. Reports about access control, uploads, generated reports, local draft storage and unintended disclosure are welcome. Please give maintainers time to investigate and coordinate publication. We will only credit reporters publicly with their consent.

The project aims to acknowledge reports within 48 hours and provide an initial assessment within five business days. Resolution targets are 30 days for critical issues and 90 days for lower severity. After releasing a fix, maintainers publish an advisory and update the changelog.

Denial-of-service testing, social engineering and physical access to servers are outside the scope of this policy. For third-party issues, describe the specific impact on this project.

## Before handling real inspections

- Restrict access during initial setup. Use HTTPS and a dedicated origin for each installation.
- Use separate local and deployment credentials. Keep backups, uploads, generated reports and client build settings out of version control.
- Use a trusted browser profile. Pending inspection answers and photos can remain in IndexedDB until synchronization or explicit discard. Verify synchronization before changing devices or clearing browser storage.
- Review logging, access to backups, retention and deletion procedures with the operator. Test recovery using a disposable installation.

See [deployment](docs/DEPLOYMENT.md), [operations](docs/RUNBOOK.md) and [contributor privacy checks](CONTRIBUTING.md#keep-public-examples-fictional).
