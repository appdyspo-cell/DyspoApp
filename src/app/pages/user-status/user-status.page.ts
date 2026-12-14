import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, inject, OnDestroy, NgZone, OnInit, QueryList, ViewChild, ViewChildren } from '@angular/core';
import {
  ActionSheetController,
  IonModal,
  ModalController,
  NavController,
} from '@ionic/angular';

import {
  AgendaDyspoItem,
  AgendaEvent,
  AgendaEventType,
  AppUser,
  Friend,
  FriendStatus,
  ShowHelper,
  UserDyspoStatus,
} from 'src/app/models/models';
import { UserService } from 'src/app/services/user.service';
import { OverlayEventDetail } from '@ionic/core/components';
import { AgendaService } from 'src/app/services/agenda.service';
import { Observable, Subscription } from 'rxjs';
import {
  format,
  getDate,
  getMonth,
  getYear,
  isAfter,
  isBefore,
  parseISO,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import { AgendaEventInfoComponent } from 'src/app/components/agenda-event-info/agenda-event-info.component';
import { ShareService } from 'src/app/services/share.service';
import { FriendsService } from 'src/app/services/friends.service';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { NavigationExtras } from '@angular/router';
import { StartupService } from 'src/app/services/startup.service';
import { NotificationService } from 'src/app/services/notification.service';
import { Preferences } from '@capacitor/preferences';
import { LIGHTBOX_MODAL } from 'src/app/components/lightbox-modal';
import { zoomTransition } from 'src/app/components/zoom-transition';
import { HELPER_MODAL } from 'src/app/components/helper/helper-modal';

// Morceaux des logos de statut (assets/newimg/<dossier>/<nom>.png)
/** L'animation du logo à l'ouverture de l'app n'est jouée qu'une fois par lancement */
let launchAnimationDone = false;

const DYSPO_LETTERS = ['1_d', '2_y', '3_s', '4_p', '5_o', '6_point'];
const STAMPS = ['7_with', '8_kids'];
const logoPieces = (folder: string, names: string[]) =>
  names.map((name) => `assets/newimg/${folder}/${name}.png`);

// ── Menu « créer un event » : effet éventail ──
type ZoomNavigation = NonNullable<Parameters<NavController['navigateForward']>[1]>;

const FAN_DURATION = 650;
const FAN_EASE = 'cubic-bezier(0.45, 0, 0.3, 1)';
// Un seul dépassement, sur une courbe continue : rebond sans à-coups
const FAN_BOUNCE = 'cubic-bezier(0.3, 1.35, 0.5, 1)';
/** Le bouton du bord part de derrière celui du centre (10px = espace entre les colonnes) */
const fanSide = (toCenter: 1 | -1): Keyframe[] => {
  const folded = `translateX(calc(${toCenter * 100}% + ${toCenter * 10}px)) rotate(${toCenter * 45}deg) scale(0.4)`;
  return [
    { offset: 0, transform: folded, opacity: 0 },
    { offset: 0.1, transform: folded, opacity: 0, easing: FAN_BOUNCE },
    { offset: 1, transform: 'translateX(0) rotate(0deg) scale(1)', opacity: 1 },
  ];
};
const FAN_KEYFRAMES: Record<string, Keyframe[]> = {
  '.create-menu-trigger': [
    { offset: 0, transform: 'scale(1)', opacity: 1, easing: FAN_EASE },
    { offset: 0.4, transform: 'scale(0.8)', opacity: 0 },
    { offset: 1, transform: 'scale(0.8)', opacity: 0 },
  ],
  '.create-menu-choice--center': [
    { offset: 0, transform: 'scale(0.8)', opacity: 0 },
    { offset: 0.15, transform: 'scale(0.8)', opacity: 0, easing: FAN_EASE },
    { offset: 0.6, transform: 'scale(1)', opacity: 1 },
    { offset: 1, transform: 'scale(1)', opacity: 1 },
  ],
  '.create-menu-choice--left': fanSide(1),
  '.create-menu-choice--right': fanSide(-1),
};

@Component({
    selector: 'app-user-status',
    templateUrl: './user-status.page.html',
    styleUrls: ['./user-status.page.scss'],
    standalone: false
})
export class UserStatusPage implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild(IonModal) modal!: IonModal;
  userInfo: AppUser | undefined;
  dyspoStatus = UserDyspoStatus;
  nextAgendaEvents: AgendaEvent[] = [];
  /** Tous les événements reçus de Firestore ; nextAgendaEvents en est la vue filtrée */
  private allAgendaEvents: AgendaEvent[] = [];
  /** Re-filtre chaque minute : un événement disparaît à son heure de fin */
  private nextEventsInterval?: ReturnType<typeof setInterval>;

  // ── CTA animated phrases ──────────────────────────────────────────────────
  readonly ctaPhrases = [
    'Invitez vos amis à vous retrouver 👋',
    'Créez un événement de groupe 🎉',
    'Planifiez une sortie entre amis 📅',
    'Partagez un moment en famille 🏡',
    'Organisez votre prochaine aventure ✨',
  ];
  ctaPhrase   = this.ctaPhrases[0];
  ctaVisible  = true;
  private ctaPhraseIndex = 0;
  private ctaInterval?: ReturnType<typeof setInterval>;

  invitations: AgendaEvent[] = [];
  friendsSuggested: Friend[] = [];
  friends$!: Observable<Friend[]>;
  agendaEventsSubscription!: Subscription;
  agendaDysposSubscription!: Subscription;
  invitationsSubscription!: Subscription;
  friendsSubscrition!: Subscription;
  todayFormatted = format(new Date(), 'iiii dd MMMM yyyy', { locale: fr });
  todayDyspo!: AgendaDyspoItem;
  agendaEventType = AgendaEventType;
  /** Logo de chaque statut, une image par morceau, dans l'ordre d'écriture */
  readonly statusLogo: Record<UserDyspoStatus, string[]> = {
    [UserDyspoStatus.DYSPO]: logoPieces('dyspo_lettres', DYSPO_LETTERS),
    [UserDyspoStatus.DYSPOWITHKIDS]: logoPieces('dyspo_wk_lettres', [...DYSPO_LETTERS, ...STAMPS]),
    [UserDyspoStatus.NODYSPO]: logoPieces('pas_dyspo_lettres', ['0_n', '0_o', ...DYSPO_LETTERS]),
    // Aucun statut choisi : « dyspo? » gris
    [UserDyspoStatus.UNDEFINED]: logoPieces('sans_statut_lettres', DYSPO_LETTERS),
  };
  @ViewChildren('logoPiece') private logoPieceEls!: QueryList<ElementRef<HTMLElement>>;
  private cdr = inject(ChangeDetectorRef);
  private startup = inject(StartupService);
  readonly lightbox = LIGHTBOX_MODAL;
  @ViewChild('content', { read: ElementRef }) private content!: ElementRef<HTMLIonContentElement>;
  @ViewChild('createMenuEl') private createMenuEl!: ElementRef<HTMLElement>;
  createMenuOpen = false;
  private createMenuAnimations: Animation[] = [];
  /** Position dans l'animation du menu : 0 = replié, FAN_DURATION = déplié */
  private createMenuTime = 0;
  private createMenuFrame = 0;
  /** Logo masqué en attendant l'animation d'ouverture */
  logoHidden = !launchAnimationDone;
  private resolveStatusKnown!: () => void;
  private statusKnown = new Promise<void>((resolve) => (this.resolveStatusKnown = resolve));
  showHelper = true;

  nb_notifications = 0;
  /** Demandes de participation en attente sur mes événements */
  nb_join_requests = 0;
  joinRequestsSubscription?: Subscription;

  private resumeHandle?: PluginListenerHandle;

  get totalNotifications(): number {
    return this.nb_notifications + this.friendsSuggested.length + this.nb_join_requests;
  }

  constructor(
    private zone: NgZone,
    public userSvc: UserService,
    private modalCtrl: ModalController,
    private notificationsSvc: NotificationService,
    private agendaSvc: AgendaService,
    private friendService: FriendsService,
    public navCtrl: NavController,
    private actionSheetCtrl: ActionSheetController,
    private shareSvc: ShareService
  ) {
    this.fetchData();
    this.notificationsSvc.resetBadgeCount();
    // On Resume App
    App.addListener('resume', () => {
      this.unsubscribeAll();
      this.todayFormatted = format(new Date(), 'iiii dd MMMM yyyy', {
        locale: fr,
      });
      this.notificationsSvc.resetBadgeCount();
      this.fetchData();
    }).then(handle => { this.resumeHandle = handle; });
  }

  fetchData() {
    this.friends$ = this.friendService.friends$;
    this.agendaEventsSubscription = this.agendaSvc.agendaEvents$.subscribe(
      (agendaEvents) => {
        this.allAgendaEvents = agendaEvents;
        this.refreshNextEvents();
      }
    );

    this.friendsSubscrition = this.friends$.subscribe((friends) => {
      this.friendsSuggested = friends.filter(
        (elt) => elt.friend_status === FriendStatus.SUGGESTED
      );
    });

    this.invitationsSubscription =
      this.agendaSvc.agendaEventInvitations$.subscribe((invitations) => {
        const sorted = [...invitations].sort((a, b) => {
          const d1 = parseISO(a.startISO);
          const d2 = parseISO(b.startISO);
          return isBefore(d1, d2) ? -1 : isAfter(d1, d2) ? 1 : 0;
        });
        this.invitations = sorted.filter((ev) =>
          isAfter(parseISO(ev.endISO), new Date())
        );
        this.nb_notifications = this.invitations.length;
      });

    this.joinRequestsSubscription = this.shareSvc.pendingJoinRequests$.subscribe(
      (requests) => (this.nb_join_requests = requests.length)
    );

    this.agendaDysposSubscription = this.agendaSvc.agendaDyspos$.subscribe(
      (agendaDyspos) => {
        const today = new Date().getTime();

        const result = agendaDyspos.items.filter((item) => {
          return (
            item.day === getDate(today) &&
            item.month === getMonth(today) &&
            item.year === getYear(today)
          );
        });

        if (result?.length > 0) {
          this.todayDyspo = result[0];
          this.resolveStatusKnown();
        } else {
          this.todayDyspo = {
            time: today,
            userDyspo: UserDyspoStatus.UNDEFINED,
            month: getMonth(today),
            year: getYear(today),
            day: getDate(today),
          };
        }
      }
    );
  }

  private unsubscribeAll() {
    this.agendaEventsSubscription?.unsubscribe();
    this.invitationsSubscription?.unsubscribe();
    this.friendsSubscrition?.unsubscribe();
    this.agendaDysposSubscription?.unsubscribe();
    this.joinRequestsSubscription?.unsubscribe();
  }

  /**
   * Événements affichés sur l'accueil : en cours ou à venir. Un événement reste
   * visible jusqu'à son heure de fin (badge « En cours » pendant qu'il a lieu).
   */
  refreshNextEvents() {
    const now = new Date();
    this.nextAgendaEvents = this.allAgendaEvents
      .filter((agEvent) => isAfter(parseISO(agEvent.endISO), now))
      .sort((a, b) => {
        const d1 = parseISO(a.startISO);
        const d2 = parseISO(b.startISO);
        return isBefore(d1, d2) ? -1 : isAfter(d1, d2) ? 1 : 0;
      });
  }

  isOngoing(agEvent: AgendaEvent): boolean {
    const now = new Date();
    return !isAfter(parseISO(agEvent.startISO), now) && isAfter(parseISO(agEvent.endISO), now);
  }

  ionViewWillEnter() {
    this.refreshNextEvents();
  }

  async ngOnInit() {
    this.nextEventsInterval = setInterval(() => this.refreshNextEvents(), 60_000);

    this.ctaInterval = setInterval(() => {
      this.ctaVisible = false;
      setTimeout(() => {
        this.ctaPhraseIndex = (this.ctaPhraseIndex + 1) % this.ctaPhrases.length;
        this.ctaPhrase = this.ctaPhrases[this.ctaPhraseIndex];
        this.ctaVisible = true;
      }, 380);
    }, 3200);

    if (this.userSvc.userInfo?.firstConnexion) {
      const { value } = await Preferences.get({ key: this.userSvc.helperKey(ShowHelper.DASHBOARD) });
      if (!value) {
        this.showHelper = true;
        const modal = await this.modalCtrl.create({
          ...HELPER_MODAL,
          componentProps: {
            showHelper: ShowHelper.DASHBOARD,
          },
        });
        modal.present();

        await Preferences.set({
          key: this.userSvc.helperKey(ShowHelper.DASHBOARD),
          value: 'SHOWN',
        });
      }
    }
  }

  ngOnDestroy() {
    if (this.ctaInterval) clearInterval(this.ctaInterval);
    if (this.nextEventsInterval) clearInterval(this.nextEventsInterval);
    cancelAnimationFrame(this.createMenuFrame);
    this.unsubscribeAll();
    this.resumeHandle?.remove();
  }

  /**
   * Déplie ou replie le menu « créer un event » ; le repli joue la même animation à l'envers.
   * Les animations restent en pause et on avance nous-mêmes leur position à chaque image :
   * la lecture à l'envers du navigateur (playbackRate négatif) se referme mal sur Android.
   */
  setCreateMenu(open: boolean) {
    if (open === this.createMenuOpen) return;
    this.createMenuOpen = open;
    cancelAnimationFrame(this.createMenuFrame);
    if (!this.createMenuAnimations.length) {
      this.createMenuAnimations = Object.entries(FAN_KEYFRAMES).map(([selector, keyframes]) => {
        const animation = this.createMenuEl.nativeElement
          .querySelector(selector)!
          .animate(keyframes, { duration: FAN_DURATION, fill: 'both' });
        animation.pause();
        return animation;
      });
    }
    const end = open ? FAN_DURATION : 0;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.createMenuTime = end;

    let last = performance.now();
    const step = (now: number) => {
      // 32 ms au plus par image : si le téléphone rame, l'animation ralentit au lieu de sauter
      const elapsed = Math.min(Math.max(now - last, 0), 32);
      last = now;
      this.createMenuTime = open
        ? Math.min(this.createMenuTime + elapsed, end)
        : Math.max(this.createMenuTime - elapsed, end);
      this.createMenuAnimations.forEach((animation) => (animation.currentTime = this.createMenuTime));
      if (this.createMenuTime !== end) {
        this.createMenuFrame = requestAnimationFrame(step);
      } else if (!open) {
        // Replié : on rend la main au CSS, dont l'état de repos est identique
        this.createMenuAnimations.forEach((animation) => animation.cancel());
        this.createMenuAnimations = [];
      }
    };
    this.zone.runOutsideAngular(() => (this.createMenuFrame = requestAnimationFrame(step)));
  }

  /** Après un choix, le menu se replie une fois le zoom vers la page suivante terminé */
  closeCreateMenuAfterZoom() {
    setTimeout(() => this.setCreateMenu(false), 700);
  }

  /** Le bouton survolé « respire » : il grossit et rétrécit en boucle, puis revient en douceur */
  breathe(event: PointerEvent, on: boolean) {
    const image = (event.currentTarget as HTMLElement).querySelector('img')!;
    const from = getComputedStyle(image).transform;
    image.getAnimations().forEach((animation) => animation.cancel());
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (on) {
      image.animate(
        { transform: ['scale(1)', 'scale(1.08)'] },
        { duration: 700, easing: 'ease-in-out', iterations: Infinity, direction: 'alternate' }
      );
    } else {
      image.animate({ transform: [from, 'scale(1)'] }, { duration: 250, easing: 'ease-out' });
    }
  }

  // pointerdown et pas click : iOS n'envoie pas de click quand on touche une zone non cliquable.
  // Toucher un choix ne referme pas ici (le clic serait perdu) : c'est fait au clic, dans le HTML.
  @HostListener('document:pointerdown', ['$event.target'])
  onPointerDown(target: EventTarget | null) {
    if (this.createMenuOpen && !(target as Element | null)?.closest?.('.create-menu-choice')) {
      this.setCreateMenu(false);
    }
  }

  ionViewWillLeave() {
    this.setCreateMenu(false);
  }

  cancel() {
    this.modal.dismiss(null, 'cancel');
  }

  confirm() {}

  updateStatus(dyspoStatus: UserDyspoStatus) {
    this.modal.dismiss(dyspoStatus, 'confirm');
  }

  onWillDismiss(event: Event) {
    const ev = event as CustomEvent<OverlayEventDetail<string>>;
    if (ev.detail.role === 'confirm') {
      const previous = this.todayDyspo.userDyspo;
      this.todayDyspo.userDyspo = ev.detail.data as UserDyspoStatus;
      this.agendaSvc.updateOrCreateDyspo(this.todayDyspo);
      if (this.todayDyspo.userDyspo !== previous) this.animateStatusLogo();
    }
  }

  /** Masque la barre de défilement de la page : elle est dans le shadow DOM d'ion-content, hors d'atteinte du SCSS */
  async ngAfterViewInit() {
    const scroller = await this.content.nativeElement.getScrollElement();
    const style = document.createElement('style');
    style.textContent = '.inner-scroll { scrollbar-width: none } .inner-scroll::-webkit-scrollbar { display: none }';
    scroller.getRootNode().appendChild(style);
  }

  async ionViewDidEnter() {
    if (launchAnimationDone) {
      this.logoHidden = false;
      return;
    }
    launchAnimationDone = true;
    await this.startup.done;
    // Sans statut reçu au bout de 2,5 s (pas de réseau, aucun statut ce jour), on affiche le logo par défaut
    await Promise.race([this.statusKnown, new Promise((resolve) => setTimeout(resolve, 2500))]);
    this.logoHidden = false;
    this.animateStatusLogo(450); // le temps que l'écran de démarrage s'efface
  }

  /**
   * Les lettres du logo tombent du haut de l'écran dans un ordre aléatoire, le « ! » en dernier.
   * Avec kids : « with » puis « kid(s) » sont ensuite tamponnés.
   * `start` : attente en ms (par défaut, le temps que la fenêtre de choix se ferme).
   */
  private animateStatusLogo(start = 280) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.cdr.detectChanges(); // affiche le logo du nouveau statut
    const letters = this.logoPieceEls.map((el) => el.nativeElement);
    const stamps =
      this.todayDyspo.userDyspo === UserDyspoStatus.DYSPOWITHKIDS
        ? letters.splice(-STAMPS.length)
        : [];
    const mark = letters.pop();
    for (let i = letters.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [letters[i], letters[j]] = [letters[j], letters[i]];
    }
    const step = 110;
    letters.forEach((el, i) => this.dropLetter(el, start + i * step));
    const markDelay = start + letters.length * step + 160;
    if (mark) this.dropLetter(mark, markDelay);
    stamps.forEach((el, i) => this.stamp(el, markDelay + 720 + i * 400, i));
  }

  /** Arrive de près, s'écrase sur la page, puis se relâche */
  private stamp(el: HTMLElement, delay: number, index: number) {
    el.style.transformOrigin = ['78% 68%', '87% 88%'][index]; // centre de « with », de « kid(s) »
    el.animate(
      [
        { transform: 'scale(2.4)', opacity: 0, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
        { transform: 'scale(0.9)', opacity: 1, offset: 0.6, easing: 'ease-out' },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 340, delay, fill: 'backwards' }
    );
  }

  private dropLetter(el: HTMLElement, delay: number) {
    const top = el.getBoundingClientRect().bottom;
    el.animate(
      [
        { transform: `translateY(${-top}px)`, easing: 'cubic-bezier(0.45, 0, 0.9, 0.55)' },
        { transform: 'translateY(0)', offset: 0.56, easing: 'cubic-bezier(0.2, 0.6, 0.35, 1)' },
        { transform: 'translateY(-16px)', offset: 0.76, easing: 'cubic-bezier(0.65, 0, 0.8, 0.4)' },
        { transform: 'translateY(0)' },
      ],
      { duration: 800, delay, fill: 'backwards' }
    );
  }

  async openAgendaEventInfo(agendaEvent: AgendaEvent) {
    const modal = await this.modalCtrl.create({
      component: AgendaEventInfoComponent,
      componentProps: {
        agendaEvent,
        isInvitation: false,
        isMulti: agendaEvent.is_multi,
      },
    });
    modal.present();
    await modal.onWillDismiss();
  }

  async openInvitation(agendaEvent: AgendaEvent) {
    const modal = await this.modalCtrl.create({
      component: AgendaEventInfoComponent,
      componentProps: {
        agendaEvent,
        isInvitation: true,
        isMulti: agendaEvent.is_multi,
      },
    });
    modal.present();
    await modal.onWillDismiss();
  }

  async openCreateEventPerso() {
    const navigationExtras: ZoomNavigation = {
      animation: zoomTransition,
      state: {
        tsDate: new Date().getTime(),
        is_multi: false,
      },
    };
    this.navCtrl.navigateForward(
      '/agenda/me/create-event/new',
      navigationExtras
    );
  }

  async openCreateEventDyspo() {
    const navigationExtras: ZoomNavigation = {
      animation: zoomTransition,
      state: {
        tsDate: new Date().getTime(),
        is_multi: true,
        is_kids: false,
      },
    };
    this.navCtrl.navigateForward(
      '/agenda/me/create-event/new',
      navigationExtras
    );
  }

  async openCreateEventDyspoWithKids() {
    const navigationExtras: ZoomNavigation = {
      animation: zoomTransition,
      state: {
        tsDate: new Date().getTime(),
        is_multi: true,
        is_kids: true,
      },
    };
    this.navCtrl.navigateForward(
      '/agenda/me/create-event/new',
      navigationExtras
    );
  }

  async openCreateEvent() {
    const buttons = [
      {
        text: 'Personnel',
        data: { is_multi: false },
      },
      {
        text: 'Groupe',
        data: { is_multi: true },
      },
    ];

    const actionSheet = await this.actionSheetCtrl.create({
      header: "Saisissez le type de l'événement",
      cssClass: 'dyspo-sheet',
      buttons,
    });

    await actionSheet.present();

    const result = await actionSheet.onDidDismiss();
    if (result.data) {
      const navigationExtras: NavigationExtras = {
        state: {
          tsDate: new Date().getTime(),
          is_multi: result.data.is_multi,
        },
      };
      this.navCtrl.navigateForward(
        '/agenda/me/create-event/new',
        navigationExtras
      );
    }
  }

  openAllNotifications() {
    this.navCtrl.navigateForward('/notifications-list');
  }
}
