# Archive Vault 4 • Forge execution

Open My Rules in Jira. Use a saved filter or JQL and explicitly select projects. Matching records are constrained to those projects. Use zip as the destination. The optional Windows helper delivers only matching paired destinations. Forge itself has no local filesystem access, EC2 dependency or Jira token prompt. Legacy Python and webtrigger instructions do not apply to version 3.

## Runs
- Dry run evaluates the query, metadata and expected attachment volume without downloading binaries or creating a ZIP.
- Manual run queues a full snapshot as the requesting user. Schedules use the rule creator. The scheduler checks every five minutes and handles up to 15 minutes of delay within the same local day.
- Original Jira items are unchanged. No Jira native archive, attachment deletion or storage reclamation occurs.
- Process Log refreshes every ten seconds when visible. Expand an entry and choose Download ZIP. Only the run owner with current rule access can retrieve the ZIP. Store a durable copy before it expires after 24 hours. Expiry of access is distinct from physical storage cleanup.
- Each ZIP includes manifest.json, one issue.json per issue with selected fields, visible comments and optional change history, plus original attachment bytes when enabled. Paths include attachment IDs. Download verifies SHA-256.
- Each run is limited to 50 issues and 10 MiB of uncompressed input including metadata. Split larger requests into narrower filters. A dry run estimates binary size only. There is no incremental export in this version.
- To publish, first activate Confluence on the same site and install the app there. In Process Log select an existing page ID, confirm that everyone who can read that page may receive the content, then attach the ZIP. Publishing is manual.

## Error email
In Jira Automation create an incoming webhook rule that requires no work items and includes a Send email action. Set recipients using {{webhookData.recipientsCsv}}, subject using {{webhookData.ruleName}}, and body using {{webhookData.error}} and {{webhookData.executionId}}. Save the URL and secret under Configuration → Failure notifications, then save error recipients in the main configuration. The endpoint is stored as a Forge KVS secret. Check the Automation audit log to verify actual delivery. Only caught execution failures trigger this integration.

## Development
Run npm ci, npm test, npm run typecheck, npm run build:ui and forge lint. Deploy to development using forge deploy -e development. Keep the approved Jira installation up to date. Do not start the earlier Windows worker. Never include webhook secrets in source or log files.
