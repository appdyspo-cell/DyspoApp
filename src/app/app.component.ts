import { Component, inject, NgZone } from '@angular/core';
import { Auth, User, authState, user } from '@angular/fire/auth';
import { ModalController, NavController, Platform } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { Observable, Subscription } from 'rxjs';
import { UserService } from './services/user.service';
import { LoggerService } from './services/logger.service';
import { FriendsService } from './services/friends.service';
import { ChatService } from './services/chat.service';
import { AgendaService } from './services/agenda.service';
import { NotificationService } from './services/notification.service';
import { environment } from 'src/environments/environment';
import { clearCacheOnNextLaunch, rememberCacheOwner } from './services/offline-cache';
import { UsageService } from './services/usage.service';
import { StartupService } from './services/startup.service';
import { SplashScreen } from '@capacitor/splash-screen';
import { App } from '@capacitor/app';
import { UtilsService } from './services/utils.service';
import { Contacts } from '@capacitor-community/contacts';
import { AppUser } from './models/models';
import { AgendaEventInfoComponent } from './components/agenda-event-info/agenda-event-info.component';
import { SharedEventComponent } from './components/shared-event/shared-event.component';
import { ReferralService } from './services/referral.service';
import { ShareService } from './services/share.service';
import { CustodyRenewalModalComponent, CustodyRenewalResult } from './components/custody-renewal/custody-renewal-modal.component';
import { CalendarOnboardingModalComponent, CalendarOnboardingResult } from './components/calendar-onboarding/calendar-onboarding-modal.component';
import { RemoteConfig, fetchAndActivate, getValue } from '@angular/fire/remote-config';

@Component({
    selector: 'app-root',
    templateUrl: 'app.component.html',
    styleUrls: ['app.component.scss'],
    standalone: false
})
export class AppComponent {
  //userSubscription: Subscription;
  user$: Observable<User | null>;
  authState$: Observable<User | null>;
  authStateSubscription: Subscription;
  isLoading = true;
  /** Réseau lent au démarrage : message sous le logo, l'app continue d'essayer */
  slowConnection = false;
  private startup = inject(StartupService);
  private usageSvc = inject(UsageService);

  constructor(
    private auth: Auth,
    public platform: Platform,
    private translate: TranslateService,
    private navController: NavController,
    private modalCtrl: ModalController,
    private ngZone: NgZone,
    private remoteConfig: RemoteConfig,

    private userSvc: UserService,
    private logger: LoggerService,
    private friendsSvc: FriendsService,
    private agendaSvc: AgendaService,
    private chatSvc: ChatService,
    private notificationSvc: NotificationService,
    private utils: UtilsService,
    private referralSvc: ReferralService,
    private shareSvc: ShareService
  ) {
    const that = this;
    // window.onerror = function (msg, url, lineNo, columnNo, error) {
    //   that.logger.sendUncaughtError(
    //     msg,
    //     url,
    //     lineNo,
    //     columnNo,
    //     error,
    //     that.userSvc.userInfo?.uid
    //   );
    //   return false;
    // };
    //Lang

    this.translate.setDefaultLang('fr');
    this.loadScripts();

    this.translate.use('fr');

    // Cacher immédiatement le splash screen natif (launchShowDuration: 0 dans capacitor.config.ts).
    // L'overlay Angular startup-loader (fond blanc + logo texte + bulles) est l'unique écran de chargement visible.
    // Sur navigateur web, SplashScreen.hide() est un no-op.
    SplashScreen.hide();

    this.user$ = user(this.auth);
    this.authState$ = authState(this.auth);

    this.authStateSubscription = this.authState$.subscribe(
      (aUser: User | null) => {
        //handle auth state changes here. Note, that user will be null if there is no currently logged in user.

        if (aUser) {
          this.logger.logDebug('authStateSubscription', aUser);

          rememberCacheOwner(aUser.uid);

          // Réseau lent ou coupé et rien encore sur le téléphone : on prévient et on
          // laisse Firestore réessayer (l'utilisateur est connecté, pas de retour au login).
          const slowConnectionTimer = setTimeout(
            () => this.ngZone.run(() => (this.slowConnection = true)),
            5000
          );

          // Init user svc
          this.userSvc
            .subscribeUserInfo(aUser.uid)
            .then((appUser) => {
              clearTimeout(slowConnectionTimer);
              this.initAllServices(appUser.uid!);
              this.logger.logDebug('validateAuthState userInfo ---> ', appUser);
              this.navController.navigateRoot('/tabs');
              setTimeout(() => {
                this.hideStartupLoader();
                this.checkForUpdate();
                // App ouverte depuis un lien d'événement alors qu'elle était fermée
                this.openPendingDeepLink();
                this.openPendingShare();
                // Ces étapes modifient le compte : on attend le profil à jour du serveur,
                // celui du téléphone peut dater de la dernière utilisation.
                this.userSvc.serverProfileReady.then(() => {
                  const freshUser = this.userSvc.userInfo;
                  if (freshUser?.uid !== aUser.uid) return;
                  // Popup unique de 1ère configuration (utilisateurs existants sans calendrier)
                  // checkFirstCalendarSetup s'enchaîne avec checkCustodyRenewal si besoin.
                  this.checkFirstCalendarSetup(freshUser).then(() => {
                    this.checkCustodyRenewal(freshUser);
                  });
                  // Parrainage : invitation en attente, puis validation si le filleul est actif
                  this.referralSvc.afterLogin(freshUser);
                });
              }, 1200);
            })
            .catch(async (err) => {
              clearTimeout(slowConnectionTimer);
              // Première connexion via un provider social (Google/Apple/Facebook) :
              // l'utilisateur Firebase Auth existe mais n'a pas encore de profil Firestore.
              if (err?.msg === 'Utilisateur non trouvé' && aUser.email) {
                try {
                  await this.userSvc.createMinimalUserDoc(aUser);
                  const appUser = await this.userSvc.subscribeUserInfo(aUser.uid);
                  this.initAllServices(appUser.uid!);
                  this.navController.navigateRoot('/tabs');
                  setTimeout(() => {
                    this.hideStartupLoader();
                    // Inscription Google / Apple après un lien d'invitation
                    this.referralSvc.afterLogin(appUser);
                  }, 1200);
                  return;
                } catch (provisionErr) {
                  this.logger.logDebug(
                    'ERR createMinimalUserDoc ',
                    provisionErr
                  );
                }
              }
              this.logger.logDebug('ERR validateAuthState ', err);
              this.navController.navigateRoot('/login');
              this.utils.showToastError(err.msg);
              this.hideStartupLoader();
            });
        } else {
          setTimeout(() => {
            this.hideStartupLoader();
          }, 800);
          this.logger.logDebug(
            'authStateSubscription NOUSER -> navigateRoot: Login'
          );
          this.navController.navigateRoot('/login');

          clearCacheOnNextLaunch();
          this.killAllServices();
          this.userSvc.unsubscribeUserInfo();
        }
      }
    );

    // Fin de la "première connexion" : dès que l'app passe en arrière-plan,
    // on arrête de proposer les popups tutoriel (ShowHelper) même sur les
    // pages jamais visitées.
    App.addListener('appStateChange', (state) => {
      if (!state.isActive && this.userSvc.userInfo?.firstConnexion) {
        this.userSvc.endFirstConnexion();
      }
    });

    // Deep links : dyspo://event/<uid> (lien « Ouvrir l'événement » ajouté dans
    // le calendrier du téléphone). Mémorisé puis ouvert dès que l'utilisateur
    // est connecté — à chaud tout de suite, à froid après l'init des services.
    const handleDeepLink = (url: string | undefined) => {
      // Invitation de parrainage : dyspo://invite/<code>?fn=<prénom>&em=<email>&mk=<1|0>
      // (page https://hello.dyspo.app/i/<code>) → inscription pré-remplie
      const invite = url?.match(/^dyspo:\/\/invite\/([A-Za-z0-9]+)(?:\?(.*))?/);
      if (invite) {
        this.handleInviteLink(invite[1], new URLSearchParams(invite[2] || ''));
        return;
      }
      // Lien de partage : dyspo://share/<code> (page https://hello.dyspo.app/e/<code>)
      const share = url?.match(/^dyspo:\/\/share\/([A-Za-z0-9]+)/);
      if (share) {
        this.ngZone.run(() => {
          this.pendingShareToken = share[1];
          if (this.userSvc.userInfo?.uid) {
            this.openPendingShare();
          }
        });
        return;
      }
      const match = url?.match(/^dyspo:\/\/event\/([^/?#]+)/);
      if (!match) return;
      this.ngZone.run(() => {
        this.agendaSvc.pendingDeepLinkEventUid = decodeURIComponent(match[1]);
        if (this.userSvc.userInfo?.uid) {
          this.openPendingDeepLink();
        }
      });
    };
    App.addListener('appUrlOpen', (event) => handleDeepLink(event.url));
    // Démarrage à froid : selon la plateforme, appUrlOpen peut ne pas être émis
    App.getLaunchUrl()
      .then((launch) => handleDeepLink(launch?.url))
      .catch(() => {});
  }

  ngOnDestroy() {
    this.authStateSubscription.unsubscribe();
    //this.userSubscription.unsubscribe();
  }

  private pendingShareToken: string | null = null;

  /** Lien d'invitation : mémorise le parrain, puis ouvre l'inscription (ou rattache un compte tout neuf) */
  private async handleInviteLink(code: string, params: URLSearchParams) {
    await this.referralSvc.setPending({
      code: code.toUpperCase(),
      firstname: (params.get('fn') || '').slice(0, 20),
      email: (params.get('em') || '').slice(0, 80),
      makeFriends: params.get('mk') !== '0',
    });
    await this.auth.authStateReady();
    if (this.auth.currentUser) {
      // Déjà connecté : le serveur n'accepte que les comptes de moins de 7 jours
      const res = await this.referralSvc.claimPending();
      if (res?.claimed) {
        this.utils.showToastSuccess(`Vous êtes maintenant ami avec ${res.referrerFirstname}`);
      }
      return;
    }
    // Laisse l'écran de connexion s'afficher, puis ouvre l'inscription par-dessus
    setTimeout(() => {
      this.ngZone.run(() => this.navController.navigateForward('/register'));
    }, 1500);
  }

  /** Aperçu d'un événement reçu par lien de partage (« Demander à participer ») */
  private async openPendingShare() {
    const token = this.pendingShareToken;
    if (!token) return;
    this.pendingShareToken = null;
    const modal = await this.modalCtrl.create({
      component: SharedEventComponent,
      componentProps: { token },
    });
    await modal.present();
    const { data } = await modal.onWillDismiss();
    if (data?.eventUid) {
      this.agendaSvc.pendingDeepLinkEventUid = data.eventUid;
      this.openPendingDeepLink();
    }
  }

  /**
   * Ouvre la fiche de l'événement mémorisé par un deep link. Les événements
   * peuvent ne pas être encore chargés (démarrage à froid) : getEventByUid lit
   * alors directement Firestore.
   */
  private async openPendingDeepLink() {
    const uid = this.agendaSvc.pendingDeepLinkEventUid;
    if (!uid) return;
    this.agendaSvc.pendingDeepLinkEventUid = null;

    const found = await this.agendaSvc.getEventByUid(uid);
    if (!found) {
      this.utils.showToastError("Cet événement n'existe plus ou ne vous est pas accessible");
      return;
    }
    const modal = await this.modalCtrl.create({
      component: AgendaEventInfoComponent,
      componentProps: {
        agendaEvent: found.event,
        isInvitation: found.isInvitation,
        isMulti: found.event.is_multi,
      },
    });
    await modal.present();
  }

  /**
   * Popup unique affiché une seule fois aux utilisateurs (nouveaux ou existants)
   * qui n'ont jamais configuré leur calendrier : ni assistant déjà utilisé
   * (dyspo_fill_end_date_ms absent), ni disponibilité saisie à partir d'aujourd'hui.
   *
   * - Sans enfants → remplit tout en vert (DYSPO) pour 1 an.
   * - Avec enfants → affiche la grille de garde 2 semaines, puis remplit le calendrier.
   *
   * La clé localStorage `dyspo_cal_setup_<uid>` évite de ré-afficher le popup.
   */
  private async checkFirstCalendarSetup(user: AppUser): Promise<void> {
    // Déjà configuré → rien à faire
    if (user.dyspo_fill_end_date_ms) return;

    // Déjà montré lors d'une session précédente
    const storageKey = `dyspo_cal_setup_${user.uid}`;
    if (localStorage.getItem(storageKey)) return;

    // Calendrier déjà rempli à la main (sans passer par l'assistant) → ne pas
    // le proposer : il écraserait les disponibilités saisies.
    if (await this.agendaSvc.hasFilledDyspos(user.uid!)) {
      localStorage.setItem(storageKey, '1');
      return;
    }
    localStorage.setItem(storageKey, '1');

    const modal = await this.modalCtrl.create({
      component: CalendarOnboardingModalComponent,
      breakpoints: [0, 1],
      initialBreakpoint: 1,
      backdropDismiss: false,      // l'utilisateur doit répondre
      cssClass: 'calendar-onboarding-modal',
    });
    await modal.present();

    const { data } = await modal.onWillDismiss<CalendarOnboardingResult>();
    if (!data) return;

    try {
      await this.utils.showLoader();

      // Sans enfants → tableau vide → applyCustodySchedule remplit tout en DYSPO
      // Avec enfants → tableau de garde → alternance DYSPOWITHKIDS / DYSPO
      const custodyDays = data.withKids && data.custodyDays
        ? data.custodyDays
        : new Array(14).fill(false);

      await this.agendaSvc.applyCustodySchedule(user.uid!, custodyDays);

      // Mettre à jour le profil : with_kids + custody_schedule
      await this.userSvc.updateUser({
        ...user,
        with_kids: data.withKids,
        custody_schedule: custodyDays,
      });

      this.utils.hideLoader();
      this.utils.showToastSuccess('Calendrier rempli pour un an !');
    } catch (err) {
      this.utils.hideLoader();
      this.utils.showToastError(err as string);
    }
  }

  private async checkCustodyRenewal(user: AppUser) {
    if (!user.with_kids || !user.custody_schedule || !user.dyspo_fill_end_date_ms) return;

    const daysLeft = Math.ceil(
      (user.dyspo_fill_end_date_ms - Date.now()) / 86400000
    );
    if (daysLeft > 7) return;

    // Avoid showing the popup more than once per day
    const todayKey = new Date().toISOString().split('T')[0];
    const storageKey = `dyspo_renewal_shown_${user.uid}`;
    if (localStorage.getItem(storageKey) === todayKey) return;
    localStorage.setItem(storageKey, todayKey);

    const modal = await this.modalCtrl.create({
      component: CustodyRenewalModalComponent,
      componentProps: {
        currentCustodyDays: user.custody_schedule,
        daysLeft: Math.max(0, daysLeft),
      },
      breakpoints: [0, 1],
      initialBreakpoint: 1,
      cssClass: 'custody-renewal-modal',
    });
    await modal.present();

    const { data } = await modal.onWillDismiss<CustodyRenewalResult>();
    if (!data || data.action === 'later') return;

    const custodyDays =
      data.action === 'update' && data.newCustodyDays
        ? data.newCustodyDays
        : user.custody_schedule;

    try {
      await this.utils.showLoader();
      await this.agendaSvc.applyCustodySchedule(user.uid!, custodyDays, {
        refMondayMs: user.dyspo_ref_monday_ms!,
        startFromMs: user.dyspo_fill_end_date_ms!,
      });
      this.utils.hideLoader();
      this.utils.showToastSuccess('Calendrier renouvelé pour un an !');
    } catch (err) {
      this.utils.hideLoader();
      this.utils.showToastError(err as string);
    }
  }

  private async checkForUpdate(): Promise<void> {
    if (!this.platform.is('ios') && !this.platform.is('android')) return;

    try {
      this.remoteConfig.settings = {
        minimumFetchIntervalMillis: 3600000,
        fetchTimeoutMillis: 10000,
      };
      this.remoteConfig.defaultConfig = {
        android_min_version: '0.0.0',
        ios_min_version: '0.0.0',
        android_store_url: 'https://play.google.com/store/apps/details?id=com.liaisongraphique.dyspo',
        ios_store_url: 'https://apps.apple.com/app/dyspo/id6478592537',
      };
      await fetchAndActivate(this.remoteConfig);

      const appInfo = await App.getInfo();
      const currentVersion = appInfo.version; // e.g. "1.4.2"

      const minVersionKey = this.platform.is('ios') ? 'ios_min_version' : 'android_min_version';
      const storeUrlKey   = this.platform.is('ios') ? 'ios_store_url'   : 'android_store_url';

      const minVersion = getValue(this.remoteConfig, minVersionKey).asString();
      const storeUrl   = getValue(this.remoteConfig, storeUrlKey).asString();

      if (!minVersion || !storeUrl) return;

      if (this.compareVersions(currentVersion, minVersion) < 0) {
        const update = await this.utils.confirmAction({
          title: 'Mise à jour disponible',
          icon: 'download-outline',
          message: `Une nouvelle version de Dyspo est disponible. Mettez à jour l'application pour continuer à profiter de toutes les fonctionnalités.`,
          confirmText: 'Mettre à jour',
          cancelText: 'Plus tard',
        });
        if (update) this.utils.openExternal(storeUrl);
      }
    } catch (err) {
      this.logger.logDebug('checkForUpdate error (ignored)', err);
    }
  }

  private compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  /** Début de l'animation de démarrage : on la laisse aller au bout avant de la masquer */
  private readonly startupShownAt = Date.now();
  private static readonly STARTUP_MIN_MS = 2500;

  private hideStartupLoader() {
    // SplashScreen.hide() déjà appelé au boot (200ms) — pas besoin ici
    const wait = Math.max(0, AppComponent.STARTUP_MIN_MS - (Date.now() - this.startupShownAt));
    setTimeout(() => this.ngZone.run(() => {
      this.isLoading = false;
      this.startup.markDone();
    }), wait);
  }

  async initAllServices(uid: string) {
    this.friendsSvc.initService(uid);
    this.agendaSvc.initService(uid);
    this.chatSvc.initService(uid);
    this.notificationSvc.initService(uid);
    this.usageSvc.start(uid);
    // Demandes de participation sur mes événements → liste des notifications
    this.shareSvc.watchMyJoinRequests(uid, this.agendaSvc.agendaEvents$);

    if (this.platform.is('ios') || this.platform.is('android')) {
      try {
        await Contacts.requestPermissions();
      } catch (err) {
        console.log(err);
      }
      this.friendsSvc.initContacts();
    }
  }

  killAllServices() {
    this.friendsSvc.unsubscribeAllAfterLogoutEvent();
    this.agendaSvc.unsubscribeAllAfterLogoutEvent();
    this.chatSvc.unsubscribeAllAfterLogoutEvent();
    this.shareSvc.stopWatchingMyJoinRequests();
    this.usageSvc.stop();
    //this.notifSvc.unsubscribeAllAfterLogoutEvent();
  }

  loadScripts() {
    const node = document.createElement('script');
    node.src =
      'https://maps.googleapis.com/maps/api/js?key=' +
      environment.googleMapsApiKey +
      '&libraries=places&lang=fr-FR';
    node.type = 'text/javascript';
    node.async = false;
    document.getElementsByTagName('head')[0].appendChild(node);
  }
}
