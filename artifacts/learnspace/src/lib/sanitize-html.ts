const ALLOWED_TAGS = new Set([
  'BLOCKQUOTE',
  'BR',
  'CODE',
  'EM',
  'H2',
  'H3',
  'LI',
  'OL',
  'P',
  'PRE',
  'STRONG',
  'UL',
]);

const REMOVED_WITH_CONTENT = new Set([
  'IFRAME',
  'OBJECT',
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
]);

function sanitizeElement(element: Element) {
  for (const child of Array.from(element.children)) {
    sanitizeElement(child);
  }

  if (REMOVED_WITH_CONTENT.has(element.tagName)) {
    element.remove();
    return;
  }

  if (!ALLOWED_TAGS.has(element.tagName)) {
    element.replaceWith(...Array.from(element.childNodes));
    return;
  }

  for (const attribute of Array.from(element.attributes)) {
    element.removeAttribute(attribute.name);
  }
}

export function sanitizeLessonHtml(html: string): string {
  const document = new DOMParser().parseFromString(html, 'text/html');
  for (const child of Array.from(document.body.children)) {
    sanitizeElement(child);
  }
  return document.body.innerHTML;
}

const BLOG_ALLOWED_TAGS = new Set([
  ...ALLOWED_TAGS,
  'A',
  'H4',
  'IMG',
]);

function sanitizeBlogElement(element: Element) {
  for (const child of Array.from(element.children)) {
    sanitizeBlogElement(child);
  }

  if (REMOVED_WITH_CONTENT.has(element.tagName)) {
    element.remove();
    return;
  }

  if (!BLOG_ALLOWED_TAGS.has(element.tagName)) {
    element.replaceWith(...Array.from(element.childNodes));
    return;
  }

  const isLink = element.tagName === 'A';
  const isImage = element.tagName === 'IMG';
  const urlAttribute = isLink ? 'href' : isImage ? 'src' : null;

  for (const attribute of Array.from(element.attributes)) {
    if (attribute.name !== urlAttribute && !(isImage && attribute.name === 'alt')) {
      element.removeAttribute(attribute.name);
    }
  }

  if (urlAttribute) {
    const value = element.getAttribute(urlAttribute);
    try {
      const url = value ? new URL(value) : null;
      const isSafe = url && (url.protocol === 'https:' || (isImage && url.protocol === 'http:'));
      if (!isSafe) {
        element.removeAttribute(urlAttribute);
      }
    } catch {
      element.removeAttribute(urlAttribute);
    }
  }
  if (isLink && element.hasAttribute('href')) {
    element.setAttribute('target', '_blank');
    element.setAttribute('rel', 'noopener noreferrer');
  }
}

export function sanitizeBlogHtml(html: string): string {
  const document = new DOMParser().parseFromString(html, 'text/html');
  for (const child of Array.from(document.body.children)) {
    sanitizeBlogElement(child);
  }
  return document.body.innerHTML;
}