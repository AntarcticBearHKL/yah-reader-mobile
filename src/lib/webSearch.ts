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

function parseResults(html: string, limit: number): WebSearchResult[] {
  const linkPattern =
    /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const links = Array.from(html.matchAll(linkPattern));
  const results: WebSearchResult[] = [];

  for (let index = 0; index < links.length && results.length < limit; index += 1) {
    const link = links[index];
    const next = links[index + 1];
    const end = next ? next.index ?? link.index + 4000 : html.length;
    const block = html.slice(link.index + link[0].length, Math.min(end, link.index + 6000));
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

/**
 * DuckDuckGo's keyless HTML endpoint. It is free and needs no API key, but the
 * upstream may rate-limit repeated automated queries.
 */
export async function searchWeb(
  query: string,
  limit = 6
): Promise<{ query: string; source: string; results: WebSearchResult[] }> {
  const clean = query.trim();
  if (!clean) throw new Error('搜索关键词不能为空');
  const count = Math.max(1, Math.min(10, Math.floor(limit)));
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
    clean
  )}&kl=cn-zh`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Referer: 'https://html.duckduckgo.com/',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  if (response.status === 202) {
    throw new Error('联网搜索被限流，请稍后再试');
  }
  if (!response.ok) {
    throw new Error(`联网搜索失败：HTTP ${response.status}`);
  }

  const html = await response.text();
  const results = parseResults(html, count);
  return {
    query: clean,
    source: 'DuckDuckGo HTML',
    results,
  };
}
