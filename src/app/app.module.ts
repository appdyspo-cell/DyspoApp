import { NgModule, NO_ERRORS_SCHEMA } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { CustodyRenewalModalComponent } from './components/custody-renewal/custody-renewal-modal.component';
import { CalendarOnboardingModalComponent } from './components/calendar-onboarding/calendar-onboarding-modal.component';
import { RouteReuseStrategy } from '@angular/router';

import { IonicModule, IonicRouteStrategy } from '@ionic/angular';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { TranslateHttpLoader } from '@ngx-translate/http-loader';
import { registerLocaleData } from '@angular/common';
import localeEn from '@angular/common/locales/en';
import localeFr from '@angular/common/locales/fr';

//Firebase
import { getApp, initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { environment } from '../environments/environment';
import {
  provideAuth,
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
} from '@angular/fire/auth';
import {
  provideFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
} from '@angular/fire/firestore';
import { clearCacheIfNeeded, limitAuthStartupWait } from './services/offline-cache';
import { provideStorage, getStorage } from '@angular/fire/storage';
import { Capacitor } from '@capacitor/core';
import { getFunctions, provideFunctions } from '@angular/fire/functions';
import { getDatabase, provideDatabase } from '@angular/fire/database';
import { getRemoteConfig, provideRemoteConfig } from '@angular/fire/remote-config';
import { CalendarModule } from './calendar';
import { HammerModule } from '@angular/platform-browser';

export function createTranslateLoader(http: HttpClient) {
  return new TranslateHttpLoader(http, './assets/i18n/', '.json');
}

@NgModule({ declarations: [AppComponent, CustodyRenewalModalComponent, CalendarOnboardingModalComponent],
    schemas: [NO_ERRORS_SCHEMA],
    bootstrap: [AppComponent], imports: [BrowserModule,
        FormsModule,
        IonicModule.forRoot(),
        HammerModule,
        CalendarModule.forRoot({
            doneLabel: 'Save',
            closeIcon: true,
        }),
        TranslateModule.forRoot({
            loader: {
                provide: TranslateLoader,
                useFactory: createTranslateLoader,
                deps: [HttpClient],
            },
        }),
        AppRoutingModule], providers: [
        { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
        provideFirebaseApp(() => initializeApp(environment.firebaseConfig)),
        provideAuth(() => {
            const auth = Capacitor.isNativePlatform()
                ? initializeAuth(getApp(), { persistence: indexedDBLocalPersistence })
                : getAuth();
            limitAuthStartupWait(auth, 2500);
            return auth;
        }),
        provideFirestore(() => {
            const firestore = initializeFirestore(getApp(), {
                // Copie locale des données. forceOwnership : sans lui, relancer l'app juste
                // après l'avoir fermée désactiverait la copie pour toute la session.
                localCache: persistentLocalCache({
                    tabManager: Capacitor.isNativePlatform()
                        ? persistentSingleTabManager({ forceOwnership: true })
                        : persistentMultipleTabManager(),
                }),
            });
            clearCacheIfNeeded(firestore);
            return firestore;
        }),
        provideStorage(() => getStorage()),
        provideFunctions(() => getFunctions()),
        provideDatabase(() => getDatabase()),
        provideRemoteConfig(() => getRemoteConfig()),
        provideHttpClient(withInterceptorsFromDi()),
    ] })
export class AppModule {
  constructor() {
    registerLocaleData(localeEn, 'en');
    registerLocaleData(localeFr, 'fr');
  }
}
