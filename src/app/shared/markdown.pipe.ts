import { Pipe, PipeTransform, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser, isPlatformServer } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Marked, Tokens } from 'marked';
import DOMPurify from 'dompurify';

const marked = new Marked({
  gfm: true,
  breaks: true, // convert single newlines to <br>
  tokenizer: {
    // Posts use `---` as a divider and often write it right under a paragraph, where
    // Markdown would turn that whole paragraph into a heading. Headings are `#` only.
    lheading: () => undefined,
  },
  renderer: {
    // A line that is only links is what the reader does next: the site, the source.
    paragraph({ tokens }: Tokens.Paragraph) {
      const only = tokens.every((token) => token.type === 'link' || token.type === 'br' || /^[\s·|,]*$/.test(token.raw));
      return only && tokens.some((token) => token.type === 'link')
        ? `<p class="md-links">${this.parser.parseInline(tokens.filter((token) => token.type === 'link'))}</p>\n`
        : false;
    },
    // The tag is the outline level, the class is what the author wrote (`#`, `##`…).
    heading({ tokens, depth, level = depth }: Tokens.Heading & { level?: number }) {
      return `<h${level} class="md-h${depth}">${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
    link({ href, title, tokens }: Tokens.Link) {
      const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      const away = /^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${attr(href)}"${title ? ` title="${attr(title)}"` : ''}${away}>${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

/** Markdown to HTML with its headings moved below the page's own `<h2>`, whichever level they start at. */
function renderBlocks(value: string): string {
  const tokens = marked.lexer(fenceTrees(value));
  const headings = tokens.filter((token): token is Tokens.Heading => token.type === 'heading');
  const top = Math.min(...headings.map((heading) => heading.depth));
  for (const heading of headings) Object.assign(heading, { level: Math.min(heading.depth - top + 3, 6) });
  return marked.parser(tokens);
}

/** Puts a pasted directory tree (├── … └── …) in a code block: its columns only line up in one. */
export function fenceTrees(value: string): string {
  const isTree = (line = '') => /^[\s│|]*[├└]/.test(line);
  const out: string[] = [];
  let code = false;
  let tree = false;
  for (const line of value.split(/\r?\n/)) {
    if (!tree && /^\s*(```|~~~)/.test(line)) code = !code;
    if (!code && !tree && isTree(line)) {
      // The folder the tree hangs from belongs inside.
      const root = /^\S+\/$/.test(out[out.length - 1] ?? '') ? out.pop()! : null;
      out.push('', '```', ...(root ? [root] : []));
      tree = true;
    } else if (tree && !isTree(line)) {
      out.push('```');
      tree = false;
    }
    out.push(line);
  }
  if (tree) out.push('```');
  return out.join('\n');
}

@Pipe({
  name: 'markdown',
  standalone: true,
})
export class MarkdownPipe implements PipeTransform {
  constructor(
    private sanitizer: DomSanitizer,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  transform(value?: string | null): SafeHtml {
    if (!value) return '';

    let html = '';
    try {
      html = renderBlocks(value);
    } catch {
      // Fallback: escape and preserve newlines if marked fails
      const escaped = value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      html = escaped.replace(/\n/g, '<br/>');
    }

    // Sanitize
    let clean = html;
    try {
      if (isPlatformBrowser(this.platformId)) {
        // The default safe list, plus `target` for links that leave the site
        clean = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
      } else if (isPlatformServer(this.platformId)) {
        // Basic server-side sanitation to avoid XSS during SSR
        clean = html
          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
          .replace(/on\w+\s*=\s*"[^"]*"/gi, '')
          .replace(/on\w+\s*=\s*'[^']*'/gi, '')
          .replace(/javascript:/gi, '');
      }
    } catch {
      // If sanitization fails for any reason, fall back to escaped newlines
      const escaped = (value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      clean = escaped.replace(/\n/g, '<br/>');
    }

    return this.sanitizer.bypassSecurityTrustHtml(clean);
  }
}

@Pipe({
  name: 'markdownInline',
  standalone: true,
})
export class MarkdownInlinePipe implements PipeTransform {
  constructor(
    private sanitizer: DomSanitizer,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  transform(value?: string | null): SafeHtml {
    if (!value) return '';
    let html = '';
    try {
      html = marked.parseInline(value) as unknown as string;
    } catch {
      const escaped = value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      html = escaped.replace(/\n/g, '<br/>');
    }

    let clean = html;
    try {
      if (isPlatformBrowser(this.platformId)) {
        clean = DOMPurify.sanitize(html);
      } else if (isPlatformServer(this.platformId)) {
        clean = html
          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
          .replace(/on\w+\s*=\s*"[^"]*"/gi, '')
          .replace(/on\w+\s*=\s*'[^']*'/gi, '')
          .replace(/javascript:/gi, '');
      }
    } catch {
      const escaped = (value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      clean = escaped.replace(/\n/g, '<br/>');
    }

    return this.sanitizer.bypassSecurityTrustHtml(clean);
  }
}
