export const RESOURCE_TARGETS = ['task', 'goal'] as const;
export type ResourceTarget = (typeof RESOURCE_TARGETS)[number];
export const RESOURCE_ICONS = [
  'sparkles',
  'book',
  'file',
  'notes',
  'video',
  'globe',
  'link',
  'folder',
] as const;
export const RESOURCE_COLORS = ['purple', 'cyan', 'gold', 'green'] as const;
export const DEFAULT_RESOURCE_CATEGORIES = [
  { defaultKey: 'ai-conversation', name: 'AI conversation', icon: 'sparkles', color: 'purple' },
  { defaultKey: 'scientific-paper', name: 'Scientific paper', icon: 'book', color: 'cyan' },
  { defaultKey: 'documentation', name: 'Documentation', icon: 'file', color: 'cyan' },
  { defaultKey: 'research-notes', name: 'Research notes', icon: 'notes', color: 'purple' },
  { defaultKey: 'file-document', name: 'File or document', icon: 'folder', color: 'gold' },
  { defaultKey: 'video', name: 'Video', icon: 'video', color: 'gold' },
  { defaultKey: 'website', name: 'Website', icon: 'globe', color: 'green' },
  { defaultKey: 'other', name: 'Other', icon: 'link', color: 'purple' },
] as const;
