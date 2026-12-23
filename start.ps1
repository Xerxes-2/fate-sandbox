$ErrorActionPreference = "Stop"

# Starts the local web server. Configure it with environment variables; see README.
Set-Location (Split-Path -Parent $MyInvocation.MyCommand.Path)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js 24 or later is required."
  exit 1
}
if (-not (Test-Path -LiteralPath "node_modules")) {
  Write-Error "Dependencies are missing. Run pnpm install first."
  exit 1
}

& node --disable-warning=ExperimentalWarning host/main.ts
exit $LASTEXITCODE
