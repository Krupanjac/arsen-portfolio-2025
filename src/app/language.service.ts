import { DOCUMENT, PlatformLocation, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { Observable, tap } from 'rxjs';

export type Lang = 'en' | 'sr';

const SITE = 'https://krupanjac.dev';
const STORAGE_KEY = 'lang';

/** The language an address asks for: /sr and /en. src/index.html has the same rule. */
export function langOf(pathname: string): Lang | null {
  return (/^\/(en|sr)\/?$/.exec(pathname)?.[1] as Lang | undefined) ?? null;
}

/**
 * The language of the page: what the address asks for, else what the visitor
 * picked on this device, else English. A link to /sr or /en therefore opens in
 * that language for everybody, and doesn't change what they picked.
 *
 * /sr is prerendered, so its text and its link preview are Serbian before any
 * script runs. English lives at /, and /en is the same page for a link that
 * must not open in Serbian.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly translate = inject(TranslateService);
  private readonly location = inject(PlatformLocation);
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Called once, before the first component. */
  start(): void {
    const asked = langOf(this.location.pathname);
    const lang = asked ?? this.picked();
    // The page arrived in English: it stays readable until the other catalog is in.
    if (lang !== 'en' && !asked) this.translate.use('en');
    this.load(lang).subscribe({ error: () => {} });
  }

  /** The visitor's pick. The address follows it, so that it can be copied and sent. */
  pick(lang: Lang): Observable<unknown> {
    return this.load(lang).pipe(tap(() => {
      try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
      try { history.replaceState(null, '', (lang === 'en' ? '/' : `/${lang}`) + this.location.hash); } catch {}
    }));
  }

  /** The address of a section. With only a hash, `<base href="/">` would lead from /sr to the English page. */
  href(hash = ''): string {
    const path = langOf(this.location.pathname) ? this.location.pathname : '';
    return path + hash || '/';
  }

  /** Puts a section in the address bar without moving the page. */
  mark(hash = ''): void {
    try { history.replaceState(null, '', this.href(hash)); } catch {}
  }

  private load(lang: Lang): Observable<unknown> {
    return this.translate.use(lang).pipe(tap(() => this.head(lang)));
  }

  private picked(): Lang {
    if (!this.browser) return 'en';
    try { return localStorage.getItem(STORAGE_KEY) === 'sr' ? 'sr' : 'en'; } catch { return 'en'; }
  }

  /** src/index.html has all of this in English. */
  private head(lang: Lang): void {
    const title = this.translate.instant('META.TITLE');
    const description = this.translate.instant('META.DESCRIPTION');
    const url = `${SITE}/${lang === 'en' ? '' : lang}`;
    const image = `${SITE}/${lang === 'en' ? 'share' : `share.${lang}`}.jpg?v=2`;
    this.document.documentElement.lang = lang === 'sr' ? 'sr-Latn' : 'en';
    this.document.querySelector('link[rel="canonical"]')?.setAttribute('href', url);
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: this.translate.instant('META.SEARCH') });
    for (const [property, content] of Object.entries({
      'og:title': title, 'og:description': description, 'og:url': url, 'og:image': image,
      'og:image:alt': this.translate.instant('META.IMAGE_ALT'), 'og:locale': lang === 'sr' ? 'sr_RS' : 'en_US',
    })) this.meta.updateTag({ property, content });
    for (const [name, content] of Object.entries({
      'twitter:title': title, 'twitter:description': description, 'twitter:image': image,
    })) this.meta.updateTag({ name, content });
  }
}
