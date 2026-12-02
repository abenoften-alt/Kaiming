import { useCallback } from 'react';
import { toast } from '../data/toast';
import { useI18n } from '../i18n/I18nProvider';
import { fileHref, resolveLink } from './link-target';

/**
 * The one click handler for Markdown outside FilesPage. A link is a reference, never a route:
 * project paths become the file page's `path`/`line` entry point, outside paths say why they
 * cannot open, and real URLs go to a new tab. The callback returns whether it consumed the
 * click so Markdown can leave fragments to the browser.
 */
export function useMarkdownFileLinks(
  projectId: string,
  projectRoot: string,
  taskId: string | null,
  onNavigate: (path: string) => void,
): (href: string) => boolean {
  const { t } = useI18n();
  return useCallback(
    (href: string): boolean => {
      const target = resolveLink(href, projectRoot);
      if (target.kind === 'anchor') return false;
      if (target.kind === 'external') {
        window.open(target.href, '_blank', 'noopener,noreferrer');
        return true;
      }
      if (target.kind === 'outside') {
        toast(t('files.outside', { path: target.path }), 'error');
        return true;
      }
      onNavigate(fileHref(projectId, target.path, target.line, taskId));
      return true;
    },
    [projectId, projectRoot, taskId, onNavigate, t],
  );
}
