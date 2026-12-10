$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    foreach ($path in 'backend/.internal-service.key', 'backend/services/auth/serviceAccountKey.json', 'frontend/node_modules/vite/package.json') {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Required local file is missing: $path"
        }
    }
    docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml up --build -d
    if ($LASTEXITCODE) { throw 'Local backend startup failed. Check the Compose output above.' }

    $deadline = [DateTime]::UtcNow.AddSeconds(60)
    $ready = $false
    $lastProbeError = 'The readiness endpoints did not return HTTP 200.'
    do {
        # Compose publishes these ports on IPv4 loopback.
        $gatewayStatus = curl.exe --silent --noproxy '*' --max-time 2 --output NUL --write-out '%{http_code}' http://127.0.0.1:8000/
        $automationStatus = curl.exe --silent --noproxy '*' --max-time 2 --output NUL --write-out '%{http_code}' http://127.0.0.1:8005/
        if ($gatewayStatus -eq '200' -and $automationStatus -eq '200') {
            $ready = $true
            break
        }
        $lastProbeError = "Gateway HTTP $gatewayStatus, Automation HTTP $automationStatus."
        $exited = docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml ps -a --status exited --services
        if ($exited -contains 'gateway' -or $exited -contains 'automation') { break }
        Start-Sleep -Seconds 1
    } while ([DateTime]::UtcNow -lt $deadline)
    if (-not $ready) {
        docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml ps -a
        $startupLogs = docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml logs --no-color --tail 120 automation automation-worker
        if ($startupLogs -match 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR|tlsv1 alert internal error') {
            throw 'MongoDB rejected the TLS handshake. Check MongoDB Atlas Network Access and cluster availability for this machine.'
        }
        if ($startupLogs -match 'MongooseServerSelectionError|Automation database unavailable') {
            throw 'The Automation Service could not connect to MongoDB. Inspect its Compose logs.'
        }
        throw "Gateway or Automation Service did not become ready. Last probe error: $lastProbeError"
    }

    npm.cmd --prefix frontend run dev -- --strictPort
    if ($LASTEXITCODE) { throw 'Frontend startup failed.' }
} finally {
    Pop-Location
}
