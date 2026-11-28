import { describe, expect, it } from 'vitest';

import { getYouTubeEmbedUrl, getYouTubeVideoId } from '@/lib/youtube';

describe('YouTube URL handling', () => {
  it.each([
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
  ])('extracts a video ID from %s', (url) => {
    expect(getYouTubeVideoId(url)).toBe('dQw4w9WgXcQ');
  });

  it('uses the privacy-enhanced embed domain', () => {
    expect(getYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
  });

  it.each([
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=too-short',
    'not a URL',
  ])('rejects unsafe or malformed input %s', (url) => {
    expect(getYouTubeEmbedUrl(url)).toBeNull();
  });
});