import { PlatformLocation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';

import { LanguageService, langOf } from './language.service';
import { provideTestDeps } from '../testing/test-providers';

describe('LanguageService', () => {
  const location = { pathname: '/', hash: '' };
  let replaced: jasmine.Spy;
  let kept: string | null;
  let head: string;

  beforeEach(() => {
    kept = localStorage.getItem('lang');
    localStorage.removeItem('lang');
    head = document.documentElement.lang;
    Object.assign(location, { pathname: '/', hash: '' });
    replaced = spyOn(history, 'replaceState');
    TestBed.configureTestingModule({ providers: [provideTestDeps(), { provide: PlatformLocation, useValue: location }] });
  });

  afterEach(() => {
    if (kept === null) localStorage.removeItem('lang');
    else localStorage.setItem('lang', kept);
    document.documentElement.lang = head;
  });

  const started = (pathname: string, picked?: string) => {
    location.pathname = pathname;
    if (picked) localStorage.setItem('lang', picked);
    const service = TestBed.inject(LanguageService);
    service.start();
    return service;
  };
  const current = () => TestBed.inject(TranslateService).getCurrentLang();

  it('reads the language only from /sr and /en', () => {
    expect(['/sr', '/sr/', '/en', '/', '/srbija', '/projects/sr'].map(langOf)).toEqual(['sr', 'sr', 'en', null, null, null]);
  });

  it('opens /sr in Serbian and /en in English, whatever was picked before', () => {
    started('/sr', 'en');
    expect(current()).toBe('sr');
    expect(document.documentElement.lang).toBe('sr-Latn');
    expect(localStorage.getItem('lang')).toBe('en');
  });

  it('opens /en in English for a visitor who picked Serbian', () => {
    started('/en', 'sr');
    expect(current()).toBe('en');
  });

  it('opens / in the picked language, else in English', () => {
    started('/');
    expect(current()).toBe('en');
    localStorage.setItem('lang', 'sr');
    TestBed.inject(LanguageService).start();
    expect(current()).toBe('sr');
  });

  it('puts a picked language in the address and keeps the section', () => {
    const service = started('/');
    location.hash = '#projects';
    service.pick('sr').subscribe();
    expect(localStorage.getItem('lang')).toBe('sr');
    expect(replaced).toHaveBeenCalledWith(null, '', '/sr#projects');
    service.pick('en').subscribe();
    expect(replaced).toHaveBeenCalledWith(null, '', '/#projects');
  });

  it('keeps the language in the address of a section', () => {
    const service = started('/sr');
    expect(service.href('#about')).toBe('/sr#about');
    expect(service.href()).toBe('/sr');
    location.pathname = '/';
    expect(service.href('#about')).toBe('#about');
    expect(service.href()).toBe('/');
  });
});
