$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$id = [guid]::NewGuid().ToString('N')
$project = "orq-smoke-$id"
$fixture = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $project)
$firebase = Join-Path $fixture.FullName 'firebase.json'
$override = Join-Path $fixture.FullName 'compose.yml'
$firebasePath = $firebase.Replace('\','/')
$key = node -e "const c=require('node:crypto');const k=c.generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});console.log(JSON.stringify({project_id:'orq-fixture',client_email:'fixture@example.invalid',private_key:k}))"
Set-Content -LiteralPath $firebase -Value $key -Encoding ASCII
@"
services:
  mongo:
    image: mongo:7
    tmpfs: [/data/db]
  redis:
    ports: !reset []
    volumes: !reset []
    tmpfs: [/data]
  gateway:
    env_file: !reset []
    volumes: !reset []
    ports: !reset []
    environment:
      PORT: 8000
      FRONTEND_URL: http://localhost:5173
      INTERNAL_SERVICE_TOKEN: smoke-fixture
  auth:
    env_file: !reset []
    volumes: !override
      - "${firebasePath}:/app/services/auth/serviceAccountKey.json:ro"
    environment:
      PORT: 8001
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_auth_fixture
  chat:
    env_file: !reset []
    volumes: !reset []
    environment:
      PORT: 8002
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_chat_fixture
  agent:
    env_file: !reset []
    volumes: !reset []
    environment:
      PORT: 8003
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_agent_fixture
      GROQ_API_KEY: smoke-fixture
      GOOGLE_API_KEY: smoke-fixture
      OPENROUTER_API_KEY: smoke-fixture
      TAVILY_API_KEY: smoke-fixture
  billing:
    env_file: !reset []
    volumes: !reset []
    environment:
      PORT: 8004
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_billing_fixture
      RAZORPAY_KEY_ID: smoke-fixture
      RAZORPAY_KEY_SECRET: smoke-fixture
  automation:
    env_file: !reset []
    volumes: !reset []
    ports: !reset []
    environment:
      PORT: 8005
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_automation_fixture
  automation-worker:
    env_file: !reset []
    volumes: !reset []
    environment:
      INTERNAL_SERVICE_TOKEN: smoke-fixture
      MONGODB_URI: mongodb://mongo:27017/orq_automation_fixture
networks:
  default:
    internal: true
"@ | Set-Content -LiteralPath $override -Encoding ASCII

$compose = @('compose','-p',$project,'-f',"$root/backend/docker-compose.yml",'-f',"$root/backend/docker-compose.local.yml",'-f',$override)
try {
    docker @compose up -d --build
    if ($LASTEXITCODE) { throw 'Isolated stack startup failed' }
    $probe = 'Promise.all(["localhost:8000","auth:8001","chat:8002","agent:8003","billing:8004","automation:8005"].map(async host => {const res=await fetch("http://"+host+"/ready",{headers:{"x-service-token":"smoke-fixture"},signal:AbortSignal.timeout(3000)}); if(!res.ok) throw Error(host+" "+res.status); })).catch(error=>{console.error(error.message);process.exitCode=1})'
    for ($i = 0; $i -lt 30; $i++) {
        $probe | docker @compose exec -T gateway node
        if ($LASTEXITCODE -eq 0 -and (docker @compose ps --status running --services) -contains 'automation-worker') {
            '{"userId":"000000000000000000000001","name":"Smoke fixture"}' |
                docker @compose exec -T redis redis-cli -x SET session-smoke
            if ($LASTEXITCODE) { throw 'Could not seed the isolated session' }
            $signedIn = 'Promise.all(["/api/me","/api/chat/get-conversations","/api/automation/tasks"].map(async path => {const res=await fetch("http://localhost:8000"+path,{headers:{cookie:"session=smoke"},signal:AbortSignal.timeout(5000)});if(!res.ok) throw Error(path+" "+res.status);await res.json();})).catch(error=>{console.error(error.message);process.exitCode=1})'
            $signedIn | docker @compose exec -T gateway node
            if ($LASTEXITCODE) { throw 'Signed-in gateway routing check failed' }
            $boundaries = @'
const assert = require("node:assert/strict");
const base = "http://localhost:8000";
(async () => {
  assert.equal((await fetch(base + "/api/warmup/session")).status, 200);
  assert.equal((await fetch(base + "/api/automation/internal/tokens/fixture/github", { headers: { cookie: "session=smoke", "x-user-id": "forged" } })).status, 404);
  assert.equal((await fetch(base + "/api/auth/login", { method: "POST", headers: { origin: "https://unexpected.invalid" } })).status, 403);
  const data = new FormData();
  data.append("prompt", "Read the upload");
  data.append("conversationId", "000000000000000000000002");
  data.append("agent", "auto");
  data.append("file", new Blob([Buffer.alloc(2 * 1024 * 1024)], { type: "application/pdf" }), "fixture.pdf");
  assert.equal((await fetch(base + "/api/agent/chat", { method: "POST", body: data, headers: { cookie: "session=smoke" } })).status, 404);
  console.log("Gateway readiness, origin protection, internal route blocking and multipart streaming passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
'@
            $boundaries | docker @compose exec -T gateway node
            if ($LASTEXITCODE) { throw 'Gateway deployment boundary checks failed' }
            docker @compose ps --status running
            return
        }
        Start-Sleep -Seconds 2
    }
    docker @compose logs --tail 20
    throw 'One or more services did not respond'
} finally {
    docker @compose down
    Remove-Item -LiteralPath $override, $firebase
    Remove-Item -LiteralPath $fixture.FullName
}
