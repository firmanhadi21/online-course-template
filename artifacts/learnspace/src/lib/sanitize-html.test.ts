import { describe, expect, it } from 'vitest';

import { sanitizeLessonHtml } from '@/lib/sanitize-html';

describe('sanitizeLessonHtml', () => {
  it('keeps supported lesson formatting', () => {
    const html = '<h3>Heading</h3><p>Use <strong>strong</strong> text and <code>code</code>.</p>';

    expect(sanitizeLessonHtml(html)).toBe(html);
  });

  it('removes executable markup and attributes', () => {
    const html = [
      '<script>window.compromised = true</script>',
      '<p onclick="window.compromised = true">Safe text</p>',
      '<img src="missing" onerror="window.compromised = true">',
      '<iframe srcdoc="<script>window.compromised = true</script>"></iframe>',
    ].join('');

    const sanitized = sanitizeLessonHtml(html);
    const container = document.createElement('div');
    container.innerHTML = sanitized;

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('[onclick]')).toBeNull();
    expect(container.textContent).toContain('Safe text');
    expect(container.textContent).not.toContain('window.compromised');
  });
});