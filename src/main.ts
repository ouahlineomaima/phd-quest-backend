// The isolated branch cannot safely compose the legacy research application.
// Use auth-main for the explicitly composed isolated authenticated research API.
throw new Error(
  'Invalid environment configuration: Legacy research startup is disabled in this isolated feature branch.',
);
export {};
