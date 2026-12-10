// Release switch. Stored connections, approvals, and adapters remain available to future releases.
export const isIntegrationEnabled = provider => provider?.toLowerCase() !== "instagram";

export const isAutomationIntegrationEnabled = task =>
  isIntegrationEnabled(task.targetApp) && (task.workflowType !== "social_post" || isIntegrationEnabled("instagram"));

export const integrationDisabledMessage = "This integration is unavailable in the current release.";
