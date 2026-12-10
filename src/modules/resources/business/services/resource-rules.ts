import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import type { ResourceTargetRef } from '../../persistence/interfaces/resource.interface';
export const resourceNameKey = (name: string) => name.trim().toLowerCase();
export function resourceObjectId(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id))
    throw new BadRequestException('A valid resource, category or goal ID is required.');
  return new Types.ObjectId(id);
}
export function resourceUrl(input: string) {
  try {
    if (
      typeof input !== 'string' ||
      input.trim().length > 4096 ||
      Array.from(input.trim()).some(
        (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error();
    const parsed = new URL(input.trim());
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname
    )
      throw new Error();
    return { url: input.trim(), normalizedUrl: parsed.href };
  } catch {
    throw new BadRequestException('Enter a valid HTTP or HTTPS URL without embedded credentials.');
  }
}
export function resourceProvider(normalizedUrl: string) {
  const hostname = new URL(normalizedUrl).hostname.toLowerCase();
  const providers: [string[], string][] = [
    [['chatgpt.com', 'chat.openai.com'], 'ChatGPT'],
    [['claude.ai'], 'Claude'],
    [['gemini.google.com'], 'Gemini'],
    [['arxiv.org'], 'arXiv'],
    [['doi.org'], 'DOI'],
    [['youtube.com', 'youtu.be'], 'YouTube'],
    [['notion.so', 'notion.site'], 'Notion'],
    [['drive.google.com', 'docs.google.com'], 'Google Drive'],
    [['github.com'], 'GitHub'],
  ];
  return (
    providers.find(([hosts]) =>
      hosts.some((host) => hostname === host || hostname.endsWith('.' + host)),
    )?.[1] ?? 'Website'
  );
}
export function checkedTarget(input: ResourceTargetRef): ResourceTargetRef {
  if (input.targetType === 'goal') resourceObjectId(input.targetRef);
  else if (
    input.targetType !== 'task' ||
    !/^\d{4}-\d{2}-\d{2}:[a-z0-9][a-z0-9_-]{0,63}$/.test(input.targetRef)
  )
    throw new BadRequestException('Task references must use the stable weekId:taskId identity.');
  return input;
}
export const resourceTargetKey = (target: ResourceTargetRef) =>
  target.targetType + ':' + target.targetRef;
export function pagination(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    hasPrevious: page > 1,
    hasNext: page * pageSize < total,
  };
}
