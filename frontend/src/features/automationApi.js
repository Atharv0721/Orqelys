import api from "../../utils/axios";

export const automationApi = {
  getOverview: async () => (await api.get("/api/automation/overview")).data,
  listTasks: async (params = {}) =>
    (await api.get("/api/automation/tasks", { params })).data,
  createTask: async (payload) =>
    (await api.post("/api/automation/tasks", payload)).data,
  updateTask: async (id, payload) =>
    (await api.patch(`/api/automation/tasks/${id}`, payload)).data,
  pauseTask: async (id) =>
    (await api.post(`/api/automation/tasks/${id}/pause`)).data,
  resumeTask: async (id) =>
    (await api.post(`/api/automation/tasks/${id}/resume`)).data,
  cancelTask: async (id) =>
    (await api.post(`/api/automation/tasks/${id}/cancel`)).data,
  rescheduleTask: async (id, payload) =>
    (await api.post(`/api/automation/tasks/${id}/reschedule`, payload)).data,
  retryTask: async (id) =>
    (await api.post(`/api/automation/tasks/${id}/retry`)).data,
  getTaskHistory: async (id) =>
    (await api.get(`/api/automation/tasks/${id}/history`)).data,
  downloadWorkflowDocument: async (taskId, executionId, kind) =>
    (await api.get(`/api/automation/tasks/${taskId}/history/${executionId}/files/${kind}`)).data,
  listExecutions: async () =>
    (await api.get("/api/automation/executions")).data,

  listConnections: async () =>
    (await api.get("/api/automation/connections")).data,
  startOAuth: async (provider, payload = {}) =>
    (await api.post(`/api/automation/connections/${provider}/oauth/start`, payload))
      .data,
  connectToken: async (provider, payload) =>
    (
      await api.post(
        `/api/automation/connections/${provider}/connect-token`,
        payload
      )
    ).data,
  disconnectProvider: async (provider) =>
    (await api.post(`/api/automation/connections/${provider}/disconnect`)).data,

  listApprovals: async (status = "all") =>
    (await api.get("/api/automation/approvals", { params: { status } })).data,
  approveAction: async (id, payload = {}) =>
    (await api.post(`/api/automation/approvals/${id}/approve`, payload)).data,
  rejectAction: async (id, decisionNote = "") =>
    (await api.post(`/api/automation/approvals/${id}/reject`, { decisionNote }))
      .data,

  listNotifications: async () =>
    (await api.get("/api/automation/notifications")).data,
  markNotificationRead: async (id) =>
    (await api.post(`/api/automation/notifications/${id}/read`)).data,
  snoozeNotification: async (id, minutes = 10) =>
    (await api.post(`/api/automation/notifications/${id}/snooze`, { minutes }))
      .data,

  listWorkflowTemplates: async () =>
    (await api.get("/api/agent/workflows/templates")).data,
};
