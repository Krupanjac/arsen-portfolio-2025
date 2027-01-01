/** A place a visitor can come from: `ref` goes in the link (?ref=youtube), `sites` are what the browser reports without one. */
export interface Place { ref: string; name: string; sites: string[] }

/** The places that have a ready link in the Dashboard. */
export const PLACES: ReadonlyArray<{ title: string; places: Place[] }> = [
  {
    title: 'Social and video',
    places: [
      { ref: 'youtube', name: 'YouTube', sites: ['youtube.com', 'youtu.be', 'com.google.android.youtube'] },
      { ref: 'instagram', name: 'Instagram', sites: ['instagram.com', 'com.instagram.android'] },
      { ref: 'tiktok', name: 'TikTok', sites: ['tiktok.com'] },
      { ref: 'facebook', name: 'Facebook', sites: ['facebook.com', 'fb.com', 'fb.me', 'com.facebook.katana'] },
      { ref: 'x', name: 'X (Twitter)', sites: ['x.com', 'twitter.com', 't.co', 'twitter'] },
      { ref: 'reddit', name: 'Reddit', sites: ['reddit.com', 'redd.it', 'com.reddit.frontpage'] },
      { ref: 'threads', name: 'Threads', sites: ['threads.net', 'threads.com'] },
      { ref: 'bluesky', name: 'Bluesky', sites: ['bsky.app'] },
      { ref: 'twitch', name: 'Twitch', sites: ['twitch.tv'] },
    ],
  },
  {
    title: 'Messages',
    places: [
      { ref: 'discord', name: 'Discord', sites: ['discord.com', 'discordapp.com', 'discord.gg'] },
      { ref: 'whatsapp', name: 'WhatsApp', sites: ['whatsapp.com', 'wa.me', 'com.whatsapp'] },
      { ref: 'viber', name: 'Viber', sites: ['viber.com', 'com.viber.voip'] },
      { ref: 'telegram', name: 'Telegram', sites: ['telegram.org', 't.me', 'org.telegram.messenger'] },
      { ref: 'messenger', name: 'Messenger', sites: ['messenger.com', 'com.facebook.orca'] },
      { ref: 'email', name: 'Email', sites: ['mail.google.com', 'com.google.android.gm', 'outlook.live.com', 'outlook.office.com', 'mail.yahoo.com'] },
    ],
  },
  {
    title: 'Work and code',
    places: [
      { ref: 'linkedin', name: 'LinkedIn', sites: ['linkedin.com', 'lnkd.in', 'com.linkedin.android'] },
      { ref: 'cv', name: 'Résumé', sites: [] },
      { ref: 'github', name: 'GitHub', sites: ['github.com', 'github.io'] },
      { ref: 'infostud', name: 'Infostud', sites: ['infostud.com'] },
      { ref: 'helloworld', name: 'HelloWorld.rs', sites: ['helloworld.rs'] },
      { ref: 'upwork', name: 'Upwork', sites: ['upwork.com'] },
      { ref: 'hackernews', name: 'Hacker News', sites: ['news.ycombinator.com'] },
      { ref: 'devto', name: 'DEV', sites: ['dev.to'] },
      { ref: 'steam', name: 'Steam', sites: ['steamcommunity.com', 'steampowered.com'] },
      { ref: 'itch', name: 'itch.io', sites: ['itch.io'] },
      { ref: 'artstation', name: 'ArtStation', sites: ['artstation.com'] },
    ],
  },
];

/** Search engines and assistants send people by themselves, so they need a name but no link. */
const OTHERS: Place[] = [
  { ref: 'direct', name: 'Typed or unknown', sites: [] },
  { ref: 'other', name: 'Other sites', sites: [] },
  { ref: 'google', name: 'Google', sites: ['com.google.android.googlequicksearchbox'] },
  { ref: 'bing', name: 'Bing', sites: ['bing.com'] },
  { ref: 'duckduckgo', name: 'DuckDuckGo', sites: ['duckduckgo.com'] },
  { ref: 'yandex', name: 'Yandex', sites: ['yandex.ru', 'yandex.com', 'ya.ru'] },
  { ref: 'chatgpt', name: 'ChatGPT', sites: ['chatgpt.com', 'chat.openai.com'] },
  { ref: 'claude', name: 'Claude', sites: ['claude.ai'] },
  { ref: 'perplexity', name: 'Perplexity', sites: ['perplexity.ai'] },
  { ref: 'gemini', name: 'Gemini', sites: ['gemini.google.com'] },
];
const KNOWN = [...PLACES.flatMap(({ places }) => places), ...OTHERS];

/** The name of a counted source; one nobody listed keeps its own. */
export function sourceName(source: string): string {
  const place = KNOWN.find(({ ref, sites }) => source === ref || sites.some((site) => source === site || source.endsWith(`.${site}`)));
  return place?.name ?? (/^(.+\.)?google\.(com?\.)?[a-z]{2,3}$/.test(source) ? 'Google' : source);
}

/** What /api/visit accepts as a source. */
export const toRef = (text: string): string =>
  text.toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+/, '').slice(0, 40).replace(/[-.]+$/, '');

/** /en and not /: on / a visitor who once picked Serbian would get Serbian. */
export const shareLink = (lang: 'en' | 'sr', ref: string): string => `https://krupanjac.dev/${lang}?ref=${ref}`;
