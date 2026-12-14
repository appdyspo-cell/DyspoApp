import { Injectable } from '@angular/core';
import { Firestore, doc, increment, setDoc } from '@angular/fire/firestore';
import { NavigationEnd, Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { format } from 'date-fns';
import { mapValues } from 'lodash';
import { filter } from 'rxjs';

/** Première partie de l'URL (sans /tabs) → nom de page. La même liste est dans firestore.rules (usagePages). */
const PAGES: Record<string, string> = {
  'user-status': 'statut',
  agenda: 'calendrier',
  'create-event': 'creation_event',
  friends: 'amis',
  'device-contacts': 'contacts',
  'group-list': 'discussions',
  'group-chatting': 'discussion',
  'notifications-list': 'notifications',
  parametres: 'compte',
  rewards: 'recompenses',
};

/** Revenir dans l'app après ce délai compte comme une nouvelle ouverture */
const NEW_OPEN_MS = 5 * 60_000;
/** Les pages vues sont regroupées pour limiter les écritures */
const FLUSH_MS = 30_000;

/**
 * Mesure d'utilisation pour le back-office : un document par personne et par jour
 * (`usage_days/{uid}_{AAAA-MM-JJ}`) avec le nombre d'ouvertures et de pages vues,
 * la version et le système. Aucun contenu (titre, message, lieu) n'est enregistré.
 */
@Injectable({ providedIn: 'root' })
export class UsageService {
  private uid?: string;
  private version = '';
  private day = '';
  private opens = 0;
  private pages: Record<string, number> = {};
  private lastPage = '';
  private hiddenAt = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private firestore: Firestore, private router: Router) {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.pageSeen(e.urlAfterRedirects));

    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        this.hiddenAt = Date.now();
        this.flush();
      } else if (this.hiddenAt && Date.now() - this.hiddenAt >= NEW_OPEN_MS) {
        this.addOpen();
      }
    });
  }

  async start(uid: string) {
    if (this.uid === uid) return;
    this.stop();
    this.uid = uid;
    if (Capacitor.isNativePlatform()) {
      this.version = await App.getInfo().then((info) => info.version).catch(() => '');
    }
    if (this.uid !== uid) return;
    this.addOpen();
    this.pageSeen(this.router.url);
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.uid = undefined;
    this.lastPage = '';
    this.reset();
  }

  private reset() {
    this.opens = 0;
    this.pages = {};
  }

  private addOpen() {
    if (!this.uid) return;
    this.checkDay();
    this.opens++;
    this.scheduleFlush();
  }

  private pageSeen(url: string) {
    if (!this.uid) return;
    const parts = url.split(/[?#]/)[0].split('/').filter((part) => part && part !== 'tabs');
    const page = PAGES[parts.includes('create-event') ? 'create-event' : parts[0]];
    if (!page || page === this.lastPage) return;
    this.checkDay();
    this.lastPage = page;
    this.pages[page] = (this.pages[page] || 0) + 1;
    this.scheduleFlush();
  }

  /** Passé minuit, ce qui précède appartient à la veille */
  private checkDay() {
    const today = format(new Date(), 'yyyy-MM-dd');
    if (this.day && this.day !== today) this.flush();
    this.day = today;
  }

  private scheduleFlush() {
    this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const { uid, day, opens } = this;
    const pages = mapValues(this.pages, (count) => increment(count));
    if (!uid || (!opens && !Object.keys(pages).length)) return;
    this.reset();
    // Sans réseau, Firestore garde l'écriture sur le téléphone et l'envoie plus tard
    setDoc(
      doc(this.firestore, 'usage_days', `${uid}_${day}`),
      {
        uid,
        day,
        platform: Capacitor.getPlatform(),
        version: this.version,
        last_ms: Date.now(),
        opens: increment(opens),
        pages,
      },
      { merge: true }
    ).catch((err) => console.log('ERR usage:', err));
  }
}
