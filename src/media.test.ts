import { describe, expect, it } from 'vitest';
import { Favourites } from './favourites';
import { cacheBust, isBlockedMixedContent, refreshSeconds, youtubeEmbed } from './media';

describe('refreshSeconds', () => {
  it('defaults to 60 and has a floor', () => {
    expect(refreshSeconds(undefined)).toBe(60);
    expect(refreshSeconds(0)).toBe(60);
    expect(refreshSeconds(600)).toBe(600);
    expect(refreshSeconds(2)).toBe(10);
  });
});

describe('cacheBust', () => {
  it('adds a parameter with ? or &, before any hash', () => {
    expect(cacheBust('https://a.b/c.jpg', 5)).toBe('https://a.b/c.jpg?_=5');
    expect(cacheBust('https://a.b/c.jpg?x=1', 5)).toBe('https://a.b/c.jpg?x=1&_=5');
    expect(cacheBust('https://a.b/c.jpg#f', 5)).toBe('https://a.b/c.jpg?_=5#f');
  });
});

describe('youtubeEmbed', () => {
  const id = 'RqLv2bZFYEM';
  it('understands the usual link forms', () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/live/${id}?si=abc`,
      `https://youtu.be/${id}`,
      `https://m.youtube.com/watch?v=${id}&t=3`,
      `https://www.youtube.com/embed/${id}`,
    ]) {
      expect(youtubeEmbed(url)).toMatch(new RegExp(`^https://www\\.youtube-nocookie\\.com/embed/${id}\\?`));
    }
  });

  it('embeds a channel live stream', () => {
    expect(youtubeEmbed('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/live')).toContain(
      'embed/live_stream?channel=UCabcdefghijklmnopqrstuv',
    );
  });

  it('returns null for anything else', () => {
    expect(youtubeEmbed('https://www.youtube.com/@somechannel')).toBeNull();
    expect(youtubeEmbed('https://vimeo.com/123')).toBeNull();
    expect(youtubeEmbed('garbage')).toBeNull();
  });
});

describe('isBlockedMixedContent', () => {
  it('blocks http media on https pages only', () => {
    expect(isBlockedMixedContent('http://x/y.jpg', 'https:')).toBe(true);
    expect(isBlockedMixedContent('http://x/y.jpg', 'http:')).toBe(false);
    expect(isBlockedMixedContent('https://x/y.jpg', 'https:')).toBe(false);
  });
});

describe('Favourites', () => {
  it('toggles, persists and survives bad storage contents', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const favs = new Favourites(storage);
    expect(favs.toggle('a')).toBe(true);
    expect(new Favourites(storage).has('a')).toBe(true);
    expect(favs.toggle('a')).toBe(false);
    data.set('webcam.favourites.v1', '{not json');
    expect(new Favourites(storage).all.size).toBe(0);
  });
});
