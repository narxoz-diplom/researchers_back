import { parseYoutubeUrl } from './youtube-url';

describe('parseYoutubeUrl', () => {
  const id = 'RTa4SPtriiY';
  it.each([
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?si=AbCdEf123`,
    `https://www.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?v=${id}&t=120s`,
    `https://www.youtube.com/watch?feature=share&v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtube.com/live/${id}?feature=share`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `  https://youtu.be/${id}  `,
  ])('reads the id from %s', (url) => {
    expect(parseYoutubeUrl(url)?.videoId).toBe(id);
  });

  it.each([
    'https://www.youtube.com/@channel',
    'https://www.youtube.com/playlist?list=PL123',
    'https://vimeo.com/123456',
    '',
  ])('rejects %s', (url) => {
    expect(parseYoutubeUrl(url)).toBeNull();
  });
});
