# Archiva AI

Open Overview, choose a Jira project and select Analyze. The report uses the first 25 visible matches in ascending update order. Ready means a completed issue older than the personal threshold with no detected active relationship or flagged evidence gap. Review includes missing data and recent activity. Retain indicates visible active linked work, a parent or a subtask. Restricted Jira content may be invisible. This is a snapshot recommendation, never a deletion decision. The initial threshold is 90 days. Settings lets administrators adjust their personal threshold.

Select issue rows to check file hashes, draft a disabled rule or collect an editable handover from up to eight issues. Check files hashes equal-size candidates only, at most eight files and 3 MiB of input. Repeated filenames alone do not prove duplication. Handover uses visible excerpts, not AI-generated conclusions.

## Native Rovo Chat

Use Ask Archiva or select Archiva AI in Rovo. Example requests, replacing PROJECT with a real key:

- Assess PROJECT issues with statusCategory = Done. List dependencies and missing evidence.
- Draft a disabled weekly Sunday rule for PROJECT issues completed and unchanged for two years, with attachments.
- Collect evidence for PROJECT and prepare a knowledge draft with decisions and source keys.
- Explain my last failed export. Distinguish a failed local delivery from a failed ZIP.
- List my recent runs and inspect the latest available archive manifest.

Use Review drafts to retrieve the latest private draft of each type within 24 hours. A new draft replaces the previous draft of that type. The rule wizard requires explicit saving. Knowledge drafts can be edited and copied. Publishing requires Confluence on the same site, the app installed there, a numeric space ID, page creation rights and audience confirmation. The action creates a new page in that space. It does not upload binaries. Use Activity for separately approved ZIP uploads.

## Verification

Run npm test, npm run typecheck, npm run build:ui and forge lint. Test with an authorized account and a project outside that account's permissions. Never supply Jira tokens or webhook secrets in chat. Verify counts against Jira and review all generated text before sharing. The manifest reader only returns issue keys and attachment counts for an owned, unexpired export. It does not search expired or locally saved ZIPs.
