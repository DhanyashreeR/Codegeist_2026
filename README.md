# Archiva · Codegeist 2026

Archiva is a Jira Cloud app built with Forge. It previews a rule, exports matching issues and attachments to a ZIP and records the result in Activity → Process log. Jira originals stay in place.

## Navigation

Open Archiva from Jira Apps. Overview shows active rules, unexpired archives and recent activity. Create exports in My Rules. Open Archives to browse issue folders or Attachments to preview images and text and download files. Star archives to add them to your personal Favorites. Stars do not extend the 24-hour ZIP lifetime. Activity includes the process and audit logs. Administrators can configure access and notifications in Settings.

## Guided rules

Select projects and a filter or JQL, preview matches, choose content and destination, then review the schedule. Save & dry run is available for enabled rules when administrators allow it. Preview sizes cover attachment bytes only.

## Build and test

The compiled Custom UI is tracked in static/aca-ui. After changing frontend source, rebuild and commit the updated bundle and any removed asset names together.

Use Node 24, npm, the Forge CLI and Python 3.13 for the optional Windows helper.

    npm ci
    npm test
    npm run typecheck
    npm run build:ui
    python worker/test_delivery.py

The manifest targets the shared Archiva Forge app. Existing contributors should keep its ID. For an independent installation, run forge register on your own copy. Run forge lint, deploy the development environment and install it on your test site. Review all requested permissions. Confluence publication requires Confluence on the same site.

## Automatic Windows delivery

The helper polls once a minute for the paired account and folder. It verifies SHA-256 and extracts each run in a separate folder. Use a dedicated local directory and protect its contents.

1. Configure the encrypted Forge variable VAULT_DELIVERY using a JSON object with actor (Atlassian account ID), folder (absolute Windows path) and secret (a fresh random 256-bit value). Use the Forge CLI encrypted stdin option. Deploy again and create a web trigger for vault-local-download.
2. Under the Windows account that will run the helper, create the local pairing file with the same folder and secret. Keep the URL and pairing file private.

~~~powershell
$dir = Join-Path $env:LOCALAPPDATA 'ArchiveVault'
New-Item -ItemType Directory -Force $dir | Out-Null
[pscustomobject]@{
    folder = Read-Host 'Absolute destination folder'
    url = Read-Host 'Forge web trigger URL'
    secret = Read-Host 'Pairing secret' -AsSecureString
} | Export-Clixml (Join-Path $dir 'delivery.xml')
.\worker\Delivery.ps1 -Once
~~~

Run Delivery.ps1 without -Once for continuous delivery. No credentials, real archives or automatic startup entries are included in this repository. See [Forge execution notes](FORGE-RUNS.md) for limits and Automation settings.
