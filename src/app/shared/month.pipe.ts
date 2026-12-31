import { Pipe, PipeTransform } from '@angular/core';

/**
 * Epoch seconds as a month in the site's language: "September", "September 2025",
 * "septembar 2025.". Intl knows Serbian already; Angular's own `date` pipe would need
 * a locale file in the bundle and prints English without it.
 */
@Pipe({ name: 'month', standalone: true })
export class MonthPipe implements PipeTransform {
  transform(seconds: number | null | undefined, lang: string, withYear = false): string {
    if (!seconds) return '';
    return new Intl.DateTimeFormat(lang === 'sr' ? 'sr-Latn-RS' : 'en', {
      month: 'long',
      ...(withYear && { year: 'numeric' }),
    }).format(seconds * 1000);
  }
}
