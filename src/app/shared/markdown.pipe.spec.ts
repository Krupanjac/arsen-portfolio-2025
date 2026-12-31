import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { SecurityContext } from '@angular/core';

import { MarkdownPipe, fenceTrees } from './markdown.pipe';

describe('MarkdownPipe', () => {
  const render = (markdown: string): HTMLElement => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const pipe = TestBed.runInInjectionContext(() => new MarkdownPipe(sanitizer, 'browser' as unknown as Object));
    const host = document.createElement('div');
    host.innerHTML = sanitizer.sanitize(SecurityContext.HTML, pipe.transform(markdown)) ?? '';
    return host;
  };

  it('puts the top heading right under the h2 of the page, whichever level the author starts at', () => {
    const tags = (markdown: string) => Array.from(render(markdown).children, (e) => `${e.tagName} ${e.className}`);
    expect(tags('# A\n## B')).toEqual(['H3 md-h1', 'H4 md-h2']);
    expect(tags('## B\n### C')).toEqual(['H3 md-h2', 'H4 md-h3']);
  });

  it('reads --- under a paragraph as a divider, not as a heading', () => {
    expect(Array.from(render('Some text.\n---\nMore.').children, (e) => e.tagName)).toEqual(['P', 'HR', 'P']);
  });

  it('opens links that leave the site in a new tab, and still sanitizes', () => {
    const host = render('[out](https://x.rs) [in](#about) [bad](javascript:alert(1)) <img src=x onerror=alert(1)>');
    const [out, local, bad] = Array.from(host.querySelectorAll('a'));
    expect([out.target, out.rel]).toEqual(['_blank', 'noopener noreferrer']);
    expect(local.hasAttribute('target')).toBeFalse();
    expect(bad?.getAttribute('href') ?? null).toBeNull();
    expect(host.querySelector('img')!.hasAttribute('onerror')).toBeFalse();
  });

  it('keeps a pasted directory tree in columns', () => {
    const tree = 'app/\n├── src/      # code\n└── README.md # text';
    expect(render(`## Structure\n${tree}\n\nAfter.`).querySelector('pre')?.textContent?.trim()).toBe(tree);
    // One that is already fenced is left alone.
    const fenced = `\`\`\`\n${tree}\n\`\`\``;
    expect(fenceTrees(fenced)).toBe(fenced);
  });

  it('sets a line that is only links apart from the text', () => {
    const host = render('Read [this](https://a.rs).\n\n[wigma.rs](https://wigma.rs) · [Source](https://github.com/x)');
    expect(Array.from(host.querySelectorAll('.md-links > a'), (a) => a.textContent)).toEqual(['wigma.rs', 'Source']);
    expect(host.querySelector('.md-links')!.textContent).toBe('wigma.rsSource');
  });
});
