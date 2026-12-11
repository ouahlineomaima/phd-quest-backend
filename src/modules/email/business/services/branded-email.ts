import { escapeHtml } from './auth-email';
/** Shared authentication/social email shell. All interpolated text is escaped by callers. */
export function brandedEmail(
  title: string,
  content: string,
  url: string,
  action: string,
  footer: string,
) {
  return `<!doctype html><html><body style="margin:0;background:#0b1020;color:#edf0ff;font-family:Arial,sans-serif;padding:32px 16px"><main style="max-width:560px;margin:auto;border:1px solid #343052;border-radius:16px;padding:28px"><h1 style="color:#a78bfa;margin:0">PhD Quest</h1><p style="color:#c4b5fd">Research. Progress. Achieve.</p><h2>${escapeHtml(title)}</h2>${content}<p style="margin:28px 0"><a style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;border-radius:8px;padding:12px 20px;font-weight:bold" href="${escapeHtml(url)}">${escapeHtml(action)}</a></p><p style="color:#c4b5fd;font-size:13px;line-height:1.6">${escapeHtml(footer)}</p></main></body></html>`;
}
