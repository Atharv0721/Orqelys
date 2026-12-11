# Private Orqelys demo deployment

Deploy from the deployment changes only after reviewing Git history. The original Compose files and PowerShell startup script remain the local entry points.

## Vercel

Use the frontend directory, Vite build and dist output. Replace the placeholder gateway destination in frontend/vercel.json. Use same-origin /api URLs by leaving VITE_SERVER_URL empty. Set VITE_CLOUD_WARMUP=true and use the existing frontend environment example for Firebase and Razorpay test public configuration. The browser chat timeout defaults to 115 seconds. This does not change Vercel's external-rewrite timeout.

## Render

Create six Free Docker Web Services. Use backend as the build context and gateway/Dockerfile or services/{auth,chat,agent,billing,automation}/Dockerfile. Each image runs npm start (node index.js). Configure Render health at /health and use /ready for dependency checks. Use public HTTPS service endpoints, shared cloud-only INTERNAL_SERVICE_TOKEN and the exact frontend origin. Use the service-specific environment examples and the cloud overlay example to assign variables. Do not copy local environment files into cloud images. For Auth, mount a Firebase Admin credential file and point GOOGLE_APPLICATION_CREDENTIALS at it. Keep Razorpay in test mode.

Use separate cloud MongoDB databases, Redis TCP TLS endpoints, Qdrant project and private S3 bucket and IAM permissions. Set a stable cloud TOKEN_ENCRYPTION_KEY before connecting accounts. The optional embedded Automation worker defaults off and defaults to concurrency one when enabled. Set AUTOMATION_CLOUD_DATABASE to the cloud Automation database name, set a cloud-only AUTOMATION_QUEUE_PREFIX, and configure REDIS_URL as rediss://. This verifies configuration shape and database name. An operator must verify that the actual Redis endpoint and MongoDB database are isolated from local use.

## Environment inventory

| Scope | Required for enabled features | Purpose |
| --- | --- | --- |
| Vercel | VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID | Firebase browser configuration |
| Vercel | VITE_RAZORPAY_KEY_ID | Test checkout public key |
| Vercel | VITE_SERVER_URL, VITE_CLOUD_WARMUP, VITE_CHAT_TIMEOUT_MS are optional | Browser API base, cloud warm-up opt-in, chat deadline in milliseconds |
| HTTP services | PORT, NODE_ENV, INTERNAL_SERVICE_TOKEN | Listener port supplied by Render, production behavior, inter-service trust |
| Gateway | FRONTEND_URL, AUTH_SERVICE, CHAT_SERVICE, AGENT_SERVICE, BILLING_SERVICE, AUTOMATION_SERVICE, REDIS_URL | Allowed browser origin, HTTP destinations, sessions |
| Auth | MONGODB_URI, REDIS_URL, GOOGLE_APPLICATION_CREDENTIALS or platform ADC | Identity and credits, Redis sessions, Firebase Admin credentials |
| Chat | MONGODB_URI | Conversations and messages |
| Agent | MONGODB_URI, REDIS_URL, AUTH_SERVICE, CHAT_SERVICE, AUTOMATION_SERVICE | Agent data and internal service routing |
| Agent AI | GROQ_API_KEY, GOOGLE_API_KEY, OPENROUTER_API_KEY, TAVILY_API_KEY, POLLINATIONS_API_KEY | Configured model, embedding, search and image providers |
| Agent storage | QDRANT_URL, QDRANT_API_KEY, AWS_REGION, AWS_BUCKET_NAME, AWS_ACCESS_KEY_ID, AWS_SECRET_KEY | Vector and artifact storage |
| Agent storage (optional) | AWS_SESSION_TOKEN | Required when access key and secret are temporary AWS credentials |
| Billing | MONGODB_URI, AUTH_SERVICE, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Test order records, credit updates and payment verification |
| Automation | MONGODB_URI, REDIS_URL, AUTH_SERVICE, AGENT_SERVICE, FRONTEND_URL, GATEWAY_URL, TOKEN_ENCRYPTION_KEY | Tasks, queue, billing and workflows, OAuth callback and stable token encryption |
| Automation integrations | GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET | Required for their browser OAuth flows |
| Worker | AUTOMATION_WORKER_ENABLED, AUTOMATION_WORKER_CONCURRENCY, AUTOMATION_CLOUD_DATABASE, AUTOMATION_QUEUE_PREFIX | Embedded worker activation, concurrency, expected cloud DB name, isolated queue |
| Optional integrations | TELEGRAM_BOT_TOKEN, GITHUB_TOKEN, MCP_ALLOW_HTTP, MCP_ALLOWED_STDIO_COMMANDS | Optional service fallback or constrained MCP configuration. Keep insecure transport and executable overrides unset unless reviewed. |
| Disabled integration | META_APP_ID, META_APP_SECRET | Unused while Instagram is disabled |

Set the Agent?s optional `QDRANT_COLLECTION_PREFIX` to `orqelys-staging` for staging. This produces names like `orqelys-staging-pdf-<userId>-<conversationId>`. Leave it unset or empty locally to keep existing PDF conversations accessible. A prefix separates collection names. Use separate clusters or collection-scoped credentials for access enforcement.

## Staging checks

1. Run the unmodified local Compose command and confirm each service and the separate local worker. Set no cloud-only flags locally.
2. Validate signed-in session persistence, logout and redirects under the same-origin Vercel route. Test a PDF upload larger than 1 MiB and test the 20 MiB file boundary.
3. Test Redis TLS, command timeout, reconnects, Lua, blocking TCP commands, delayed and recurring jobs against the isolated Upstash database. Capture idle command and connection deltas over 15 minutes, then repeat with synthetic workload and extrapolate monthly usage.
4. Restart Automation with pending, overdue and stale-running fixture tasks. Confirm no duplicate dispatch, and review uncertain outcomes rather than retrying external mutations. Simulate cold start by allowing the service to sleep naturally.
5. Validate owner isolation, provider callbacks and supported read/write staging with named test accounts. Use mocks or approved test destinations, and Razorpay test payments only.

Use existing Automation workflows for background jobs. Measure image generation, PDF indexing, PDF and PPT exports, multi-agent workflows and multi-file Drive synthesis through the proxy before proposing a new durable operation API. After a timeout, check history and approvals before retrying.

A future external scheduler can deliver signed, replay-protected due-task notifications using task revision and a bounded retry window. A receiver would verify signature, approval, revision and state, then enqueue via BullMQ using the same deterministic job identity. Cancel or supersede the wake message when a task changes. Check provider limits and Render idle rules before enabling it. The scheduler is not implemented. Render Free does not guarantee exact-time execution, and there is no keep-alive traffic in this design.

## Telegram connectivity diagnosis

A saved Telegram connection means Automation previously obtained a bot profile via getMe. It does not confirm that the destination chat is writable or that the current worker can reach Telegram.

Run `node tests/probe-telegram.mjs` from the Automation service directory on the machine or container running the worker. The probe reports DNS answers, IPv4 TCP and HTTPS status without using any bot token or sending messages. An HTTP response, including a redirect or a 4xx, confirms DNS/TCP/TLS reachability for that probe. On Render Free, which has no shell, an operator can temporarily run `sh -c 'node tests/probe-telegram.mjs; exec npm start'` as the Automation Docker start command and read the result in Render logs. Restore the normal start command afterward.

If the Render network cannot establish a connection to Telegram, use the existing standalone Automation worker on a trusted machine you already operate, where the probe succeeds. Configure it with the isolated cloud MongoDB, Redis queue and internal service settings, keep bot credentials server-side, and disable the Render embedded worker for that queue before switching. The worker connects directly to Telegram over TLS. No public relay is required. Use a separate local environment for local tasks. Scheduling depends on the worker host remaining online.

Previously paused uncertain jobs still require manual reconciliation. Check the destination chat before replacing one with a newly approved task.

## Local rollback

Identify the deployment commit and revert it on deployment/render-vercel. Rebuild the affected images with the original Compose command. Do not reset databases or remove volumes. The original working branches remain independently usable.
