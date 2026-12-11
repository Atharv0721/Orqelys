param([switch]$WorkflowArtifacts, [switch]$CreditConcurrency, [switch]$LiveCalendar, [switch]$LiveDocuments, [switch]$LiveDriveSynthesis, [switch]$Telegram)
$ErrorActionPreference = 'Stop'
$suffix = [guid]::NewGuid().ToString('N')
$mongoName = "orq-test-mongo-$suffix"
$redisName = "orq-test-redis-$suffix"
$created = @()
$saved = @{}
foreach ($name in 'MONGODB_URI','REDIS_URL','ORQ_DISPOSABLE_TEST') {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name)
}
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker run --rm -d --name $mongoName --tmpfs /data/db -p 127.0.0.1::27017 mongo:7
    if ($LASTEXITCODE) { throw 'Test MongoDB startup failed' }
    $created += $mongoName
    docker run --rm -d --name $redisName --tmpfs /data -p 127.0.0.1::6379 redis:7-alpine
    if ($LASTEXITCODE) { throw 'Test Redis startup failed' }
    $created += $redisName
    $mongoPort = (docker port $mongoName 27017).Split(':')[-1]
    $redisPort = (docker port $redisName 6379).Split(':')[-1]
    $env:MONGODB_URI = "mongodb://127.0.0.1:$mongoPort/orq_test"
    $env:REDIS_URL = "redis://127.0.0.1:$redisPort"
    $env:ORQ_DISPOSABLE_TEST = 'yes'
    if ($CreditConcurrency) {
        node ../auth/tests/verify-credit-concurrency.mjs
    } elseif ($Telegram) {
        node tests/verify-telegram.mjs
    } elseif ($LiveDocuments) {
        node tests/verify-workflow-artifacts.mjs --live-documents
    } elseif ($LiveCalendar) {
        node tests/verify-workflow-artifacts.mjs --live-calendar
    } elseif ($LiveDriveSynthesis) {
        node tests/verify-workflow-artifacts.mjs --live-drive-synthesis
    } elseif ($WorkflowArtifacts) {
        node tests/verify-workflow-artifacts.mjs
    } else {
        node tests/verify-worker-isolated.mjs
    }
    if ($LASTEXITCODE) { throw 'Isolated worker verification failed' }
} finally {
    foreach ($name in $created) { docker stop $name }
    foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
    Pop-Location
}
