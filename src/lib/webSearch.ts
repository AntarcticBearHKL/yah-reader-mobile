import { UA } from './constants';

export type WebSearchResult = {
  title: string;
  url: string;
  snippet: string;
};

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code))
    );
}

function stripHtml(text: string): string {
  return decodeEntities(text.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function realUrl(href: string): string {
  const value = href.replace(/&amp;/g, '&');
  const match = value.match(/[?&]uddg=([^&]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return value;
    }
  }
  if (value.startsWith('//')) return `https:${value}`;
  return value;
}

function parseDuckDuckGo(html: string, limit: number): WebSearchResult[] {
  const linkPattern =
    /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const links = Array.from(html.matchAll(linkPattern));
  const results: WebSearchResult[] = [];

  for (let index = 0; index < links.length && results.length < limit; index += 1) {
    const link = links[index];
    const next = links[index + 1];
    const end = next ? next.index ?? link.index + 4000 : html.length;
    const block = html.slice(
      link.index + link[0].length,
      Math.min(end, link.index + 6000)
    );
    const snippetMatch = block.match(
      /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/i
    );
    const title = stripHtml(link[2]);
    const url = realUrl(link[1]);
    if (!title || !url) continue;
    results.push({
      title,
      url,
      snippet: snippetMatch ? stripHtml(snippetMatch[1]) : '',
    });
  }

  return results;
}

function parseBingRss(html: string, limit: number): WebSearchResult[] {
  const items = Array.from(html.matchAll(/<item>([\s\S]*?)<\/item>/gi));
  const results: WebSearchResult[] = [];
  for (const item of items) {
    if (results.length >= limit) break;
    const title = item[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const link = item[1].match(/<link>([\s\S]*?)<\/link>/i)?.[1];
    const description = item[1].match(
      /<description>([\s\S]*?)<\/description>/i
    )?.[1];
    const cleanTitle = title ? stripHtml(title) : '';
    const cleanUrl = link ? stripHtml(link) : '';
    if (!cleanTitle || !cleanUrl) continue;
    results.push({
      title: cleanTitle,
      url: cleanUrl,
      snippet: description ? stripHtml(description) : '',
    });
  }
  return results;
}

async function fetchHtml(url: string, headers: Record<string, string>) {
  return fetch(url, { headers });
}

/**
 * Keyless web search. DuckDuckGo's HTML endpoint is the primary provider;
 * Bing's HTML endpoint is a fallback for networks where DuckDuckGo is blocked.
 * Both are free and need no API key.
 */
export async function searchWeb(
  query: string,
  limit = 6
): Promise<{ query: string; source: string; results: WebSearchResult[] }> {
  const clean = query.trim();
  if (!clean) throw new Error('搜索关键词不能为空');
  const count = Math.max(1, Math.min(10, Math.floor(limit)));
  const headers = {
    'User-Agent': UA,
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Accept: 'text/html,application/xhtml+xml',
  };

  const providers: Array<{
    name: string;
    run: () => Promise<WebSearchResult[]>;
  }> = [
    {
      name: 'DuckDuckGo HTML',
      run: async () => {
        const response = await fetchHtml(
          `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
            clean
          )}&kl=cn-zh`,
          { ...headers, Referer: 'https://html.duckduckgo.com/' }
        );
        if (response.status === 202) {
          throw new Error('DuckDuckGo 被限流');
        }
        if (!response.ok) {
          throw new Error(`DuckDuckGo HTTP ${response.status}`);
        }
        return parseDuckDuckGo(await response.text(), count);
      },
    },
    {
      name: 'Bing RSS',
      run: async () => {
        const response = await fetchHtml(
          `https://www.bing.com/search?q=${encodeURIComponent(
            clean
          )}&format=rss&setlang=zh-Hans&mkt=zh-CN`,
          headers
        );
        if (!response.ok) {
          throw new Error(`Bing HTTP ${response.status}`);
        }
        return parseBingRss(await response.text(), count);
      },
    },
  ];

  let lastError: unknown;
  for (const provider of providers) {
    try {
      const results = await provider.run();
      if (results.length) {
        return { query: clean, source: provider.name, results };
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) throw lastError;
  return { query: clean, source: 'DuckDuckGo HTML', results: [] };
}
