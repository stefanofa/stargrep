// Tracing every request stores far more than anyone reads, so one request in a hundred keeps its spans.
// Logs stay unsampled, so an error is always recorded.
export const observability = {
  enabled: true,
  logs: { enabled: true, invocationLogs: true },
  traces: { enabled: true, headSamplingRate: 0.01 },
};
