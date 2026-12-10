export const PROVIDER_CATALOG = [
  {
    id: "github",
    priority: 1,
    name: "GitHub",
    category: "Developer",
    description:
      "Connect GitHub to inspect repositories, files, issues, and PRs, or create approved issues.",
    authModes: ["oauth", "pat"],
    scopes: ["read:user", "public_repo"],
    privateRepoScopes: ["read:user", "repo"],
    envRequired: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    setupInstructions:
      "Create a GitHub OAuth App at GitHub Settings → Developer settings → OAuth Apps, set callback URL to <GATEWAY_URL>/api/automation/connections/github/callback, and add GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET to backend/services/automation/.env (or connect directly with a Personal Access Token).",
  },
  {
    id: "google_calendar",
    priority: 2,
    name: "Google Calendar",
    category: "Productivity",
    description:
      "Retrieve upcoming events and schedule, update, or cancel authorized calendar meetings.",
    authModes: ["oauth"],
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/calendar.events",
    ],
    envRequired: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    setupInstructions:
      "Enable Google Calendar API in Google Cloud Console, create an OAuth 2.0 Web Client with callback <GATEWAY_URL>/api/automation/connections/google_calendar/callback, and set GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET.",
  },
  {
    id: "gmail",
    priority: 3,
    name: "Gmail",
    category: "Communication",
    description:
      "Retrieve authorized email threads, create drafts, and send or schedule approved emails.",
    authModes: ["oauth"],
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/gmail.send",
    ],
    envRequired: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    setupInstructions:
      "Enable Gmail API in Google Cloud Console, add callback <GATEWAY_URL>/api/automation/connections/gmail/callback, and set GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET.",
  },
  {
    id: "reminders",
    priority: 4,
    name: "Alarms & Reminders",
    category: "Built-in",
    description:
      "Durable one-time and recurring reminders with in-app alerts, snooze, and optional browser push notifications.",
    authModes: ["builtin"],
    scopes: ["in_app_notifications", "browser_notifications"],
    envRequired: [],
    setupInstructions:
      "Built-in and active automatically. Enable browser notifications in Settings for desktop alerts when the browser is permitted.",
  },
  {
    id: "instagram",
    priority: 5,
    name: "Instagram",
    category: "Social",
    description:
      "Schedule and publish approved posts to eligible Instagram Professional (Business/Creator) accounts via official Meta Graph API.",
    authModes: ["oauth"],
    scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list"],
    envRequired: ["META_APP_ID", "META_APP_SECRET"],
    setupInstructions:
      "Create a Meta App in developers.facebook.com, enable Instagram Graph API, link an Instagram Business/Creator account to a Facebook Page, complete Meta App Review for instagram_content_publish, and set META_APP_ID & META_APP_SECRET.",
  },
  {
    id: "telegram",
    priority: 6,
    name: "Telegram",
    category: "Messaging",
    description:
      "Send scheduled reports, alerts, and approved messages through the official Telegram Bot API.",
    authModes: ["bot_token"],
    scopes: ["send_message"],
    envRequired: [],
    setupInstructions:
      "Create a bot with @BotFather on Telegram, obtain your bot token and chat ID (send /start to your bot), and enter them in Connect Telegram (or set TELEGRAM_BOT_TOKEN in .env).",
  },
  {
    id: "google_drive",
    priority: 7,
    name: "Google Drive",
    category: "Storage",
    description:
      "Retrieve authorized Drive files, summarize supported documents, and save generated reports with permission.",
    authModes: ["oauth"],
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.file",
    ],
    envRequired: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    setupInstructions:
      "Enable Google Drive API in Google Cloud Console, add callback <GATEWAY_URL>/api/automation/connections/google_drive/callback, and set GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET.",
  },
  {
    id: "google_tasks",
    priority: 8,
    name: "Google Tasks",
    category: "Productivity",
    description:
      "Create, retrieve, and update Google Tasks items and task-driven automations.",
    authModes: ["oauth"],
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/tasks",
    ],
    envRequired: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    setupInstructions:
      "Enable Google Tasks API in Google Cloud Console, add callback <GATEWAY_URL>/api/automation/connections/google_tasks/callback, and set GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET.",
  },
];

export function isProviderEnvConfigured(provider) {
  const def = PROVIDER_CATALOG.find((p) => p.id === provider);
  if (!def) return false;
  if (!def.envRequired || def.envRequired.length === 0) return true;
  return def.envRequired.every((key) => Boolean(process.env[key]?.trim()));
}

export function getProviderDefinition(provider) {
  return PROVIDER_CATALOG.find((p) => p.id === provider) || null;
}
