// The isolated branch cannot safely compose the legacy research application.
// Use auth-main for the development auth/workspace API; Mission 3 owns integration.
throw new Error(
  'Invalid environment configuration: Legacy research startup is disabled in this isolated feature branch.',
);
export {};
