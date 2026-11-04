# Plex Discord Presence - installer for Windows (PowerShell 5.1 or 7+).
#
#   irm __INSTALL_BASE_URL__/install.ps1 | iex
#
# To uninstall:
#   & ([scriptblock]::Create((irm __INSTALL_BASE_URL__/install.ps1))) uninstall
#
# What it does, in order:
#   1. Uses the node.exe on your PATH if it is version 18 or newer. Otherwise it
#      downloads Node.js (pinned version below) into your user profile and
#      checks its SHA-256 before unpacking. Nothing is installed system-wide.
#   2. Downloads presence.js at a pinned release and checks its SHA-256.
#   3. Runs "presence.js setup" (Plex sign-in in your browser), "install"
#      (a hidden Scheduled Task for your user at logon) and "status".
#
# It needs no administrator rights (and refuses to run elevated), only talks
# HTTPS to nodejs.org and GitHub, and sends no telemetry. Everything lands in
# %USERPROFILE%\.plex-discord-presence (or $env:PLEX_DISCORD_PRESENCE_HOME).
#
# Options (environment variables):
#   $env:PDP_DOWNLOAD_ONLY = "1"   download and verify everything, then stop before setup
#
# Everything lives in one function that is only called on the last line, so a
# download that breaks off half-way runs nothing. Because "irm | iex" runs in
# your session, the function never calls "exit" (that would close your window).

function Invoke-PlexDiscordPresenceInstaller {
  param([string]$Action = 'install')

  # Local to this function, so your session's settings stay as they were.
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is much faster without the progress bar

  # ---------- pinned versions (update together with the checksums) ----------
  $AppVersion = '2.1.0'
  $AppCommit  = '84a6880ccb2a7d44fb993967ce0237b493c3a0f3'   # tag v2.1.0
  $AppUrl     = "https://raw.githubusercontent.com/zeroxmrcl/plex-discord-presence/$AppCommit/presence.js"
  $AppSha256  = '534e88c1a359e0a8dcf91481dee0285158798ce84bb0f4ae6dc46b4f74558dbd'

  $NodeVersion  = '24.22.1'
  $NodeMinMajor = 18
  # From https://nodejs.org/dist/v24.22.1/SHASUMS256.txt
  $NodeSha256 = @{
    'win-x64'   = 'd2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5'
    'win-arm64' = 'a0c807319fede24c4a0d8f84564c82a619bd313b16b10c007c383c2609e99171'
  }

  # ---------- helpers ----------
  function Say([string]$msg)  { Write-Host "==> $msg" }
  function Warn([string]$msg) { Write-Host "warning: $msg" -ForegroundColor Yellow }

  # Download $Url to $OutFile, HTTPS only.
  function Get-Download([string]$Url, [string]$OutFile) {
    if (-not $Url.StartsWith('https://')) { throw "refusing non-HTTPS URL: $Url" }
    Invoke-WebRequest -Uri $Url -OutFile $OutFile -UseBasicParsing
  }

  # Throw unless $File has SHA-256 $Expected.
  function Assert-Sha256([string]$File, [string]$Expected) {
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash.ToLowerInvariant()
    if ($actual -ne $Expected) {
      Remove-Item -LiteralPath $File -Force
      throw "checksum mismatch for $(Split-Path -Leaf $File)`n  expected $Expected`n  got      $actual`nThe download was deleted. Please try again later or report this."
    }
  }

  # Major version of node.exe at $Path, or 0 if it does not run.
  function Get-NodeMajor([string]$Path) {
    try {
      $v = & $Path -p "process.versions.node.split('.')[0]" 2>$null
      if ($LASTEXITCODE -eq 0) { return [int]$v }
    } catch { }
    return 0
  }

  # Run presence.js and stop if it fails.
  function Invoke-App([string]$Node, [string]$App, [string[]]$AppArgs) {
    & $Node $App @AppArgs
    if ($LASTEXITCODE -ne 0) { throw "presence.js $($AppArgs -join ' ') failed (exit code $LASTEXITCODE)" }
  }

  # Older Windows PowerShell may still default to TLS 1.0; GitHub and nodejs.org need 1.2+.
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  } catch { }

  $PdpHome = if ($env:PLEX_DISCORD_PRESENCE_HOME) { $env:PLEX_DISCORD_PRESENCE_HOME } else { Join-Path $env:USERPROFILE '.plex-discord-presence' }
  $NodeDir = Join-Path $PdpHome 'node'
  $LocalNode = Join-Path $NodeDir 'node.exe'

  # ---------- no admin ----------
  # The autostart is a per-user Scheduled Task; elevated, it would be set up
  # for the wrong account and with more rights than it needs.
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host 'error: please run this in a normal (not "Run as administrator") PowerShell window.' -ForegroundColor Red
    return
  }

  # ---------- uninstall ----------
  if ($Action -eq 'uninstall') {
    $installed = Join-Path $PdpHome 'app\presence.js'
    if (Test-Path -LiteralPath $installed) {
      $node = if (Test-Path -LiteralPath $LocalNode) { $LocalNode } else { (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
      if (-not $node) { throw 'no Node.js found to run the uninstaller' }
      Invoke-App $node $installed @('uninstall')
    } else {
      Say "Nothing to uninstall in $PdpHome\app"
    }
    if (Test-Path -LiteralPath $NodeDir) {
      Remove-Item -LiteralPath $NodeDir -Recurse -Force
      Say 'Removed the private Node.js copy'
    }
    Say "Done. Your config and Plex sign-in are kept in $PdpHome."
    Say "To delete them as well: Remove-Item -Recurse -Force '$PdpHome'"
    return
  }
  if ($Action -ne 'install') { throw "unknown action '$Action' (use install or uninstall)" }

  Say "Installing Plex Discord Presence $AppVersion"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("pdp-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    # ---------- 1. Node.js ----------
    $node = $null
    $onPath = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($onPath -and (Get-NodeMajor $onPath.Source) -ge $NodeMinMajor) {
      $node = $onPath.Source
      Say "Using Node.js $(& $node --version) from $node"
    } elseif ((Test-Path -LiteralPath $LocalNode) -and ((& $LocalNode --version) -eq "v$NodeVersion")) {
      $node = $LocalNode
      Say "Using Node.js v$NodeVersion from $NodeDir"
    } else {
      if ($onPath) { Warn "Node.js on PATH is too old; a private copy will be used." }
      # A 32-bit PowerShell on 64-bit Windows reports the real CPU in PROCESSOR_ARCHITEW6432.
      $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
      $platform = switch ($cpu) {
        'AMD64' { 'win-x64' }
        'ARM64' { 'win-arm64' }
        default { throw "unsupported CPU '$cpu'. Install Node.js $NodeMinMajor+ yourself (https://nodejs.org) and run this again." }
      }
      $name = "node-v$NodeVersion-$platform"
      $zip = Join-Path $tmp "$name.zip"
      Say "Downloading Node.js v$NodeVersion ($platform) from nodejs.org"
      Get-Download "https://nodejs.org/dist/v$NodeVersion/$name.zip" $zip
      Assert-Sha256 $zip $NodeSha256[$platform]
      Say "Checksum OK, unpacking to $NodeDir"
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
      # Swap in the new copy only after it unpacked completely.
      if (Test-Path -LiteralPath $NodeDir) { Remove-Item -LiteralPath $NodeDir -Recurse -Force }
      New-Item -ItemType Directory -Path $PdpHome -Force | Out-Null
      Move-Item -LiteralPath (Join-Path $tmp $name) -Destination $NodeDir
      $node = $LocalNode
      Say "Installed Node.js $(& $node --version)"
    }
    if ($node -eq $LocalNode) {
      # Put our node first on PATH for this window only: "presence.js install"
      # uses the node.exe it finds there for the Scheduled Task, and this path
      # stays stable across updates.
      $env:Path = "$NodeDir;$env:Path"
    }

    # ---------- 2. presence.js ----------
    Say "Downloading presence.js $AppVersion from GitHub"
    $app = Join-Path $tmp 'presence.js'
    Get-Download $AppUrl $app
    Assert-Sha256 $app $AppSha256
    Say 'Checksum OK'

    if ($env:PDP_DOWNLOAD_ONLY -eq '1') {
      Say "PDP_DOWNLOAD_ONLY=1: stopping before setup."
      Say "presence.js $(& $node $app --version) runs with Node.js $(& $node --version)"
      return
    }

    # ---------- 3. setup, install, status ----------
    Say 'Step 1/3: setup (a browser window opens for the Plex sign-in)'
    Invoke-App $node $app @('setup')
    Say 'Step 2/3: install (start automatically at logon)'
    Invoke-App $node $app @('install')
    Say 'Step 3/3: status'
    Invoke-App $node $app @('status')

    Write-Host ''
    Say 'Done. Plex Discord Presence now starts when you log on.'
    Say 'Uninstall later with: & ([scriptblock]::Create((irm __INSTALL_BASE_URL__/install.ps1))) uninstall'
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# Turn errors into a red message instead of a stack trace, and keep the window open.
try {
  $pdpAction = if ($args.Count -gt 0) { [string]$args[0] } else { 'install' }
  Invoke-PlexDiscordPresenceInstaller -Action $pdpAction
} catch {
  Write-Host "error: $($_.Exception.Message)" -ForegroundColor Red
}
