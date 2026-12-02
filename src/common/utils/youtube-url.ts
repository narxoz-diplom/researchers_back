export interface ParsedYoutubeUrl {
  videoId: string;
  watchUrl: string;
}

const ID = '([a-zA-Z0-9_-]{11})';

/**
 * Every share form YouTube hands out: watch?v= (any position, m./music./www.),
 * youtu.be/, embed/ (incl. youtube-nocookie.com), shorts/, live/, v/.
 * Extra parameters such as ?si=… or &t=… are ignored.
 */
const YOUTUBE_PATTERNS = [
  new RegExp(`youtube\\.com/watch\\?(?:[^#]*&)?v=${ID}`),
  new RegExp(`youtu\\.be/${ID}`),
  new RegExp(`youtube(?:-nocookie)?\\.com/(?:embed|shorts|live|v)/${ID}`),
];

export function parseYoutubeUrl(url: string): ParsedYoutubeUrl | null {
  const input = url.trim();
  for (const pattern of YOUTUBE_PATTERNS) {
    const match = input.match(pattern);
    if (match) {
      const videoId = match[1];
      return {
        videoId,
        watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
      };
    }
  }
  return null;
}
