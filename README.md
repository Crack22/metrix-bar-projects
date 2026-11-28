# Metrix.Bar Projects

Public source archive for personal Metrix.Bar dashboard projects.

## Layout

- `projects/<project-name>/` — editable project source, build/test scripts, and project-specific documentation.
- `installed/<dashboard-id>/` — source exports of locally installed custom dashboards when available.
- `inventory.json` — non-sensitive project/source inventory.

Each project keeps its own license and attribution. Third-party dashboards are identified as such and are not presented as original work.

## Publishing and safety

Only source, tests, build tools, and documentation intended for public release belong here. Do **not** commit API tokens, passwords, cookies, account/session data, personal runtime settings, private URLs, deployment results, or local app state. Use placeholders and an `.env.example` for configuration. Review every change for secrets and personal data before pushing.

## Adding future projects

Add each new Metrix.Bar project under `projects/<project-name>/`, include the editable `.bar` source and relevant tests/build files, update `inventory.json` when present, preserve its license, then run the project tests and a secret scan before committing and pushing to this repository.
