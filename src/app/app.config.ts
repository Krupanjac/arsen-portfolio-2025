
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { LanguageService } from './language.service';
import { ApplicationConfig, inject, provideAppInitializer } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient, withFetch, withInterceptorsFromDi } from '@angular/common/http';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';


export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(appRoutes),
    // Keep the prerendered DOM instead of rendering it again. The HTTP cache that comes
    // with it hands the English catalog over with the page, so boot needs no request.
    provideClientHydration(withEventReplay()),
    provideAnimations(),
  provideHttpClient(withFetch(), withInterceptorsFromDi()),
  ...provideTranslateService(),
    provideAppInitializer(() => inject(LanguageService).start()),
    ...provideTranslateHttpLoader({ prefix: '/i18n/', suffix: '.json' })
  ]
};