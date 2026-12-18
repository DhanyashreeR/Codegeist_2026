# Archiva Assets

## Deployment

The runtime reads Assets as the signed-in caller, or as the selected execution actor in the existing queue. It never creates, retires, modifies or deletes objects. The proposed Forge manifest adds four impersonation-enabled read scopes for workspace discovery, objects, schemas and attributes. Update Jira and Confluence on the development tenant first. Confirm scheduled reads with a non-admin rule owner before enabling any production schedule. Disable asset governance on affected rules to roll back behavior.

## Using the integration

In Assets, select a project and optionally narrow issues with JQL. The dashboard checks up to 25 issues. It reads native Assets references and Jira remote links to same-site /jira/assets/object/{id} URLs. Jira web links do not populate the native Assets Linked work tab. Links embedded in comments or descriptions are outside scope. AQL filters which linked objects appear. Accepting a Rovo suggestion changes the field only. Use Check linked assets after accepting.

In My Rules, select Content and Asset governance. The default is Off. Evaluate only includes unlinked issues unless a schema or AQL filter is applied. Protect skips linked issues unless every visible linked asset is retired. Retired-only also excludes unlinked issues. A schema or AQL filter must match every linked object for an issue to enter the ZIP. The rule preview counts Jira candidates before filtering. Check the skipped count in execution history. This app exports snapshots and never deletes source issues.

The policy reads English lifecycle, status, criticality and environment attributes. Active, in-use, critical and production indicators take precedence. Only explicit retired, disposed or decommissioned values with compatible other values qualify. Inactive alone requires review. Unknown or localized field names require mapping before use. Jira permissions may hide fields. Treat missing links as unknown and choose retired-only for conservative selection. Review decisions with a human.

ZIP metadata is opt-in. It contains object IDs, keys, labels, type, timestamps, selected status fields, risk decisions and issue-to-object links. Check the audience before distributing archives. No serial numbers, IPs or arbitrary attribute dumps are requested for inclusion. The timeline uses linked issue dates and asset creation/update timestamps, not every historic state transition. Reports are Rovo-generated private Knowledge Rescue drafts for review.

## Release checklist

1. Verify the workspace is accessible and schema names load. Only one workspace is supported. The picker requests the first 100 schemas.
2. Check two known issues with distinct linked objects. Verify both native and web links in the intended tenant. Check the project and Assets permissions of the caller. An inaccessible object or incomplete API response must fail the run.
3. Verify that the active asset is retained and the retired asset passes retired-only. Run a dry run before manual export. A rule supports 50 issues, 100 linked assets and 15 object types. Narrow scope if rate limited.
4. Compare asset-summary.json, per-issue asset-details.json and relationships.json with the object records. Disable metadata and verify the files disappear.
5. Check a denied user, an invalid AQL expression, an unauthorized project, a scheduled run, Rovo AQL approval, and a reviewed report. Confirm the Rovo agent does not invent missing dependencies. No production release until the checks pass.
