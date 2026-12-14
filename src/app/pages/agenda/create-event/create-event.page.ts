import { ShareService } from 'src/app/services/share.service';
import { Component, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ActivatedRoute, NavigationExtras, Router } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { ModalController, NavController } from '@ionic/angular';
import { Preferences } from '@capacitor/preferences';
import { ChoiceOption, chooseInModal } from 'src/app/components/choice-modal/choice-modal.component';
import { HELPER_MODAL } from 'src/app/components/helper/helper-modal';

import {
  add,
  addDays,
  addHours,
  addMonths,
  addWeeks,
  addYears,
  endOfYear,
  format,
  formatISO,
  getDate,
  getDayOfYear,
  getHours,
  getMinutes,
  getMonth,
  getYear,
  isAfter,
  isBefore,
  isEqual,
  isSameDay,
  parseISO,
  set,
  setHours,
  setMinutes,
} from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import fr from 'date-fns/locale/fr';

import {
  AgendaEvent,
  AgendaEventRecurrence,
  AgendaEventStatus,
  AgendaEventType,
  AppUserWithEvents,
  Chatroom,
  CheckedFriends,
  Friend,
  FriendStatus,
  ShowHelper,
  UserDyspoStatus,
} from 'src/app/models/models';
import { fadeBackTransition } from 'src/app/components/celebration/fade-transition';
import { CelebrationService } from 'src/app/services/celebration.service';
import { AgendaService } from 'src/app/services/agenda.service';
import { FriendsService } from 'src/app/services/friends.service';
import { LoggerService } from 'src/app/services/logger.service';
import { MediaService } from 'src/app/services/media.service';
import { NotificationService } from 'src/app/services/notification.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { environment } from 'src/environments/environment';

export enum FriendSelectionType {
  FRIENDS = 'Amis',
  GROUP = 'Groupe',
}
@Component({
    selector: 'app-create-event',
    templateUrl: './create-event.page.html',
    styleUrls: ['./create-event.page.scss'],
    standalone: false
})
export class CreateEventPage implements OnInit, OnDestroy {
  @ViewChild('popoverUserEvents') popoverUserEvents: any;
  UserDyspoStatus = UserDyspoStatus;
  FriendStatus = FriendStatus;
  AgendaEventRecurrence = AgendaEventRecurrence;
  isPopoverUserEventsOpen = false;
  selectedUserEvents: AgendaEvent[] | undefined;
  tsInputDate: any;
  start_date_formatted!: string;
  end_date_formatted!: string;
  start_time_formatted!: string;
  end_time_formatted!: string;
  min_time_ISO_start!: string;
  min_time_ISO_end!: string;
  // Ionic : sans [max], le sélecteur mois/année ne propose que l'année du [min].
  max_time_ISO = formatISO(endOfYear(addYears(new Date(), 5)));
  agendaEvent: AgendaEvent | undefined;
  agendaEventType = AgendaEventType;
  pageTitle = '';
  saveLabel = '';
  friendSelectionType = FriendSelectionType;
  friendSelection: FriendSelectionType = FriendSelectionType.FRIENDS;
  selectedUser: AppUserWithEvents | undefined;
  selectedUserFriendStatus: FriendStatus | undefined;
  selectedUserFriendStatusLabel = '';
  minuteValues = '0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55';

  friends = [];
  members: AppUserWithEvents[] = [];

  autocompletePlaces: google.maps.places.AutocompletePrediction[] = [];
  inputSearch = '';

  GoogleAutocompleteSvc: google.maps.places.AutocompleteService | null = null;
  autocompletePlaceInput!: { input: string };
  mode: any;
  uid = '';
  allCanEdit: boolean = false;
  /** Tous les participants peuvent partager le lien (décoché par défaut) */
  shareAllowed: boolean = false;
  allCanSeeTitle: boolean = true;
  startTime: any;
  endTime: any;
  is_multi = false;
  new_members: string[] = [];

  isSearching = false;
  noPlaceFound = false;
  private placeTimeout?: ReturnType<typeof setTimeout>;
  showStartClock = false;
  showEndClock = false;
  private searchSubject = new Subject<string>();
  private searchSubscription?: Subscription;
  private membersInfoSubject = new Subject<void>();
  private membersInfoSubscription?: Subscription;

  get startHour(): number {
    return this.agendaEvent ? getHours(parseISO(this.agendaEvent.startISO)) : 12;
  }
  get startMinute(): number {
    return this.agendaEvent ? getMinutes(parseISO(this.agendaEvent.startISO)) : 0;
  }
  get endHour(): number {
    return this.agendaEvent ? getHours(parseISO(this.agendaEvent.endISO)) : 13;
  }
  get endMinute(): number {
    return this.agendaEvent ? getMinutes(parseISO(this.agendaEvent.endISO)) : 0;
  }

  constructor(
    private navCtrl: NavController,
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private agendaSvc: AgendaService,
    private mediaSvc: MediaService,
    private userSvc: UserService,
    private utils: UtilsService,
    private friendsSvc: FriendsService,
    private notificationsSvc: NotificationService,
    private logger: LoggerService,
    private zone: NgZone,
    private modalCtrl: ModalController,
    private shareSvc: ShareService,
    private celebrationSvc: CelebrationService
  ) {
    this.uid = this.userSvc.userInfo?.uid!;
    if ((window as any).google?.maps?.places) {
      this.GoogleAutocompleteSvc = new google.maps.places.AutocompleteService();
    }
    this.autocompletePlaceInput = { input: '' };
    this.autocompletePlaces = [];
    this.searchSubscription = this.searchSubject.pipe(
      debounceTime(300)
    ).subscribe(input => this.fetchPredictions(input));
    this.membersInfoSubscription = this.membersInfoSubject.pipe(
      debounceTime(400)
    ).subscribe(() => this.getMembersInfo());
    this.activatedRoute.params.subscribe((params) => {
      this.mode = params['mode'];
      console.log('Create ev');
      switch (this.mode) {
        case 'new':
          this.tsInputDate =
            this.router.getCurrentNavigation()?.extras.state?.['tsDate'];
          this.is_multi =
            this.router.getCurrentNavigation()?.extras.state?.['is_multi'];
          const preInvitedFriend =
            this.router.getCurrentNavigation()?.extras.state?.['preInvitedFriend'];
          // Suggestion du jeudi : plusieurs amis déjà invités
          const preInvitedUids: string[] =
            this.router.getCurrentNavigation()?.extras.state?.['preInvitedUids'] || [];
          const is_kids =
            this.router.getCurrentNavigation()?.extras.state?.['is_kids'];
          // Page « Ce week-end » : titre, heure et durée de l'idée choisie
          const navState = this.router.getCurrentNavigation()?.extras.state;
          const presetTitle: string = navState?.['title'] || '';
          const presetStart: string | undefined = navState?.['startTime']; // HH:mm
          const presetHours: number = navState?.['durationHours'] || 1; // 1 h par défaut
          let dateHPlus1 = this.defaultStart(this.tsInputDate, new Date());
          if (presetStart) {
            const [h, min] = presetStart.split(':').map(Number);
            dateHPlus1 = new Date(this.tsInputDate);
            dateHPlus1.setHours(h, min || 0, 0, 0);
          }
          const dateHPlus2 = addHours(dateHPlus1, presetHours);
          const start_date_day_of_year = getDayOfYear(dateHPlus1);
          const end_date_day_of_year = getDayOfYear(dateHPlus2);
          // const refStart = set(dateHPlus1, {
          //   hours: 0,
          //   minutes: 0,
          //   seconds: 0,
          //   milliseconds: 0,
          // });
          // const refEnd = set(dateHPlus2, {
          //   hours: 23,
          //   minutes: 59,
          //   seconds: 59,
          //   milliseconds: 999,
          // });

          const refStart = new Date(
            dateHPlus1.getFullYear(), // Année
            dateHPlus1.getMonth(), // Mois (0-11, janvier = 0)
            dateHPlus1.getDate(), // Jour du mois
            0, // Heure (23 pour 23h)
            0, // Minutes
            0, // Secondes
            0
          );

          const refEnd = new Date(
            dateHPlus2.getFullYear(), // Année
            dateHPlus2.getMonth(), // Mois (0-11, janvier = 0)
            dateHPlus2.getDate(), // Jour du mois
            23, // Heure (23 pour 23h)
            59, // Minutes
            59, // Secondes
            999
          );

          console.log('refStart', refStart);
          console.log('refEnd', refEnd);

          this.pageTitle = this.is_multi ? 'Créer un événement' : 'Créer un événement perso';
          this.saveLabel = 'Sauvegarder';

          let eventType;
          if (!this.is_multi) {
            eventType = AgendaEventType.SOLO;
          } else {
            if (is_kids) {
              eventType = AgendaEventType.KIDS;
            } else {
              eventType = AgendaEventType.NOKIDS;
            }
          }

          const preInvitedUid = preInvitedFriend?.friend_uid || preInvitedFriend?.uid;
          const invitedUids = Array.from(
            new Set([...(preInvitedUid ? [preInvitedUid] : []), ...preInvitedUids])
          ).filter((uid) => uid !== this.uid);
          // Les amis pré-invités recevront la notification d'invitation à l'enregistrement
          this.new_members = [...invitedUids];
          this.agendaEvent = {
            admin_uid: this.uid,
            members_uid: [this.uid],
            members_invited_uid: invitedUids,
            uid: 'agev_' + new Date().getTime(),
            startISO: formatISO(dateHPlus1),
            endISO: formatISO(dateHPlus2),
            title: presetTitle,
            type: eventType,
            status: AgendaEventStatus.ACTIVE,
            all_can_edit: false,
            all_can_see_title: true,
            // day: getDate(new Date(this.tsInputDate)),
            // month: getMonth(new Date(this.tsInputDate)),
            // year: getYear(new Date(this.tsInputDate)),
            avatar: 'assets/newimg/ajout_photo.jpg',
            is_multi: this.is_multi,
            recurrence: AgendaEventRecurrence.ONE,
            recurrence_nb: '0',
            start_date_day_of_year,
            end_date_day_of_year,
            start_date_year: getYear(dateHPlus1),
            end_date_year: getYear(dateHPlus2),
            start_date_ts: refStart.getTime(),
            end_date_ts: refEnd.getTime(),
            ref_start_ISO: formatISO(refStart),
            ref_end_ISO: formatISO(refEnd),
          };
          console.log('New event', this.agendaEvent);
          //   start_date_index:
          //     getDate(new Date(this.tsInputDate)).toString() +
          //     '_' +
          //     getMonth(new Date(this.tsInputDate)).toString() +
          //     '_' +
          //     getYear(new Date(this.tsInputDate)).toString(),

          //   end_date_index:
          //     getDate(new Date(this.tsInputDate)).toString() +
          //     '_' +
          //     getMonth(new Date(this.tsInputDate)).toString() +
          //     '_' +
          //     getYear(new Date(this.tsInputDate)).toString(),
          // };

          // Hydrate agendaEvent
          this.agendaEvent.start_date_formatted = this.utils.formatISODate(
            this.agendaEvent.startISO
          );
          this.agendaEvent.end_date_formatted = this.utils.formatISODate(
            this.agendaEvent.endISO
          );
          this.agendaEvent.start_time_formatted = this.utils.formatTime(
            this.agendaEvent.startISO
          );
          this.agendaEvent.end_time_formatted = this.utils.formatTime(
            this.agendaEvent.endISO
          );

          // Create chatroom
          const userChatroom: Chatroom = {
            count: 0,
            lastMessageRead: '',
            startMessageId: 0,
            nextMessageId: 0,
            isNotifications: true,
          };
          this.agendaEvent!['user_' + this.uid] = userChatroom;

          //if (isSameDay(this.tsInputDate, new Date())) {

          // Le minimum c aujourdhui
          // this.min_time_ISO_start = this.agendaEvent.startISO;
          // this.min_time_ISO_end = this.agendaEvent.startISO;
          this.min_time_ISO_start = formatISO(new Date().getTime());
          this.min_time_ISO_end = formatISO(new Date().getTime());

          //}
          console.log('min time ', this.min_time_ISO_start);

          break;
        case 'edit':
          this.saveLabel = 'Mettre à jour';
          this.pageTitle = 'Éditer un événement';
          this.agendaEvent =
            this.router.getCurrentNavigation()?.extras.state?.['agendaEvent'];
          this.is_multi = this.agendaEvent!.is_multi;
          if (this.agendaEvent?.place_description) {
            this.autocompletePlaceInput.input =
              this.agendaEvent?.place_description;
          }

          this.allCanEdit = this.agendaEvent!.all_can_edit;
          this.shareAllowed = this.agendaEvent!.share_allowed === true;
          this.allCanSeeTitle = this.agendaEvent!.all_can_see_title;

          console.log('Sert min values');
          this.min_time_ISO_start = formatISO(addHours(new Date(), 1));

          //this.min_time_ISO_end = this.min_time_ISO_start;

          this.min_time_ISO_end = this.agendaEvent!.startISO;
          break;
      }
      if (this.is_multi) {
        this.getMembersInfo();
      }
    });
  }

  async hydrateMemberDysposAndEvents(member: AppUserWithEvents) {
    // Is he my friend ?
    member.is_my_friend = this.friendsSvc.isMyFriend(member.uid);

    // Dyspos
    const dyspo = (
      await this.agendaSvc.getDyspos([member.uid], this.agendaEvent!)
    )[0];
    const dyspoStatus = dyspo.friend_dyspo;
    // Hydrate AppUser with dyspo status
    member.dyspoStatus = dyspoStatus;

    // Fetch events of members
    const events = await this.agendaSvc.getUserAgendaEvents(
      member.uid,
      this.agendaEvent!
    );

    member.agendaEvents = events.agendaEvents;
  }

  async getMembersInfo() {
    // ── Toutes les requêtes Firestore d'abord (hors zone, OK) ────────────────
    const members = await this.userSvc.getUserInfos(
      this.agendaEvent!.members_uid.concat(
        this.agendaEvent!.members_invited_uid
      )
    );

    const memberUids = members.map(m => m.uid);
    if (memberUids.length === 0) {
      this.zone.run(() => { this.members = []; });
      return;
    }

    // Fetch dyspos in one bulk call instead of individually per member
    const allDyspos = await this.agendaSvc.getDyspos(memberUids, this.agendaEvent!);
    const dyspoMap = new Map<string, UserDyspoStatus>();
    allDyspos.forEach(d => dyspoMap.set(d.friend_uid, d.friend_dyspo));

    // Parallelize members events fetching
    await Promise.all(members.map(async (member) => {
      member.is_my_friend = this.friendsSvc.isMyFriend(member.uid);
      member.dyspoStatus = dyspoMap.get(member.uid) || UserDyspoStatus.UNDEFINED;
      const events = await this.agendaSvc.getUserAgendaEvents(member.uid, this.agendaEvent!);
      member.agendaEvents = events.agendaEvents;
    }));

    // ── Assignation dans la zone Angular ────────────────────────────────────
    // @angular/fire v20 exécute les callbacks Firestore hors de la zone.
    // Sur iOS (WKWebView), zone.run() est indispensable pour déclencher le cycle CD.
    this.zone.run(() => {
      this.members = members;
    });
  }

  /** Lien déjà créé, et je peux le désactiver (admin ou éditeur) */
  get canDisableLink(): boolean {
    return (
      this.mode === 'edit' &&
      !!this.agendaEvent?.share_token &&
      this.shareSvc.canManage(this.agendaEvent, this.uid)
    );
  }

  async disableShareLink() {
    const confirmed = await this.utils.confirmAction({
      title: 'Désactiver le lien ?',
      icon: 'unlink-outline',
      message: 'Le lien déjà envoyé ne fonctionnera plus. Un nouveau lien sera créé au prochain partage.',
      confirmText: 'Désactiver',
    });
    if (!confirmed) return;
    try {
      await this.shareSvc.disableLink(this.agendaEvent!);
      this.utils.showToastSuccess('Lien désactivé');
    } catch (err) {
      this.utils.showToastError('Impossible de désactiver le lien, réessayez');
    }
  }

  async ngOnInit() {
    if (this.userSvc.userInfo?.firstConnexion) {
      const { value } = await Preferences.get({ key: this.userSvc.helperKey(ShowHelper.CREATE_EVENT) });
      if (!value) {
        const modal = await this.modalCtrl.create({
          ...HELPER_MODAL,
          componentProps: { showHelper: ShowHelper.CREATE_EVENT },
        });
        modal.present();
        await Preferences.set({ key: this.userSvc.helperKey(ShowHelper.CREATE_EVENT), value: 'SHOWN' });
      }
    }
  }

  ngOnDestroy() {
    clearTimeout(this.placeTimeout);
    this.searchSubscription?.unsubscribe();
    this.membersInfoSubscription?.unsubscribe();
  }

  /** Début proposé : le jour choisi, une heure après maintenant */
  private defaultStart(tsInputDate: number, now: Date): Date {
    const start = setHours(new Date(tsInputDate), getHours(addHours(now, 1)));
    // Jour futur : si « dans une heure » tombe la nuit (23 h – 8 h), on propose 19 h
    if (!isSameDay(start, now)) {
      const h = getHours(start);
      if (h >= 23 || h < 8) return setHours(start, 19);
    }
    // Après 23 h, « dans une heure » tombe le lendemain
    return isBefore(start, now) ? addDays(start, 1) : start;
  }

  onStartDateOnlyChanged(ev: any) {
    const newDate = parseISO(ev.detail.value);
    const existing = parseISO(this.agendaEvent!.startISO);
    const combined = set(existing, {
      year: getYear(newDate),
      month: getMonth(newDate),
      date: getDate(newDate),
    });
    this.onStartTimeChanged({ detail: { value: formatISO(combined) } });
  }

  onEndDateOnlyChanged(ev: any) {
    const newDate = parseISO(ev.detail.value);
    const existing = parseISO(this.agendaEvent!.endISO);
    const combined = set(existing, {
      year: getYear(newDate),
      month: getMonth(newDate),
      date: getDate(newDate),
    });
    this.onEndTimeChanged({ detail: { value: formatISO(combined) } });
  }

  onStartClockConfirmed(time: { hour: number; minute: number }) {
    this.showStartClock = false;
    const combined = set(parseISO(this.agendaEvent!.startISO), {
      hours: time.hour,
      minutes: time.minute,
      seconds: 0,
    });
    this.onStartTimeChanged({ detail: { value: formatISO(combined) } });
  }

  onEndClockConfirmed(time: { hour: number; minute: number }) {
    this.showEndClock = false;
    const combined = set(parseISO(this.agendaEvent!.endISO), {
      hours: time.hour,
      minutes: time.minute,
      seconds: 0,
    });
    this.onEndTimeChanged({ detail: { value: formatISO(combined) } });
  }

  /** Applique un raccourci horaire (Matinée / Journée / Soirée) */
  applyTimePreset(startH: number, startM: number, endH: number, endM: number) {
    this.onStartClockConfirmed({ hour: startH, minute: startM });
    this.onEndClockConfirmed({ hour: endH, minute: endM });
  }

  async saveOrUpdateEvent() {
    try {
      if (this.agendaEvent?.title) {
        if (!isBefore(parseISO(this.agendaEvent.startISO), parseISO(this.agendaEvent.endISO))) {
          this.utils.showToastError("L'heure de fin doit être après l'heure de début");
          return;
        }
        // Participant obligatoire seulement pour un événement de groupe (pas pour un événement perso)
        if (this.mode === 'new' && this.is_multi && this.agendaEvent.members_invited_uid.length === 0) {
          this.utils.showToastError('Invitez au moins un participant pour créer l\'événement');
          return;
        }
        this.agendaEvent.all_can_edit = this.allCanEdit;
        this.agendaEvent.share_allowed = this.shareAllowed;
        this.agendaEvent.all_can_see_title = this.allCanSeeTitle;
        //Recurrence
        const isSeries =
          this.mode === 'new' &&
          this.agendaEvent.recurrence !== AgendaEventRecurrence.ONE;
        if (isSeries) {
          const recurrence_period_int = parseInt(
            this.agendaEvent.recurrence_nb
          );
          if (this.agendaEvent.recurrence === AgendaEventRecurrence.WEEKLY) {
            this.agendaEvent.recurrence_end_ISO = formatISO(
              addMonths(
                parseISO(this.agendaEvent.startISO),
                recurrence_period_int
              )
            );
          } else {
            this.agendaEvent.recurrence_end_ISO = formatISO(
              addWeeks(
                parseISO(this.agendaEvent.startISO),
                recurrence_period_int
              )
            );
          }
          await this.agendaSvc.saveOrUpdateEvent(this.agendaEvent!, true);
        }
        // Non recurrent
        else {
          await this.agendaSvc.saveOrUpdateEvent(this.agendaEvent!, false);
        }
        // Nouveaux invités : notification (une seule pour toute une série)
        if (this.new_members.length > 0) {
          this.notificationsSvc
            .sendInviteAgendaEvent(this.new_members, this.agendaEvent, isSeries)
            .catch((e) => this.logger.sendError(e, 'sendInviteAgendaEvent', this.uid));
        }

        if (this.mode === 'new') {
          // « envoyé » seulement s'il y a des invités (pas pour un événement perso)
          const sent = this.agendaEvent.members_invited_uid.length > 0;
          await this.celebrationSvc.show(
            'Ton événement',
            sent ? 'a bien été envoyé\u00a0!' : 'a bien été créé\u00a0!',
            () => this.navCtrl.navigateBack('/tabs/user-status', { animated: true, animation: fadeBackTransition })
          );
        } else {
          this.utils.showToastSuccess('Événement modifié');
          this.navCtrl.pop();
        }
      } else {
        this.utils.showToastError("Veuillez donner un titre à l'événement");
        return;
      }
    } catch (e: any) {
      this.utils.showToastError("Erreur lors de la sauvegarde de l'événement");
      this.logger.sendError(
        e,
        'saveOrUpdateEvent',
        this.userSvc.userInfo?.uid!
      );
    }
  }

  selectFriend(friend: Friend) {}

  removeEvent() {
    this.agendaSvc.removeEvent(this.agendaEvent!);
  }

  onStartTimeChanged(ev: any) {
    console.log(ev);
    this.startTime = ev.detail.value;
    this.agendaEvent!.start_date_formatted = this.utils.formatDate(
      ev.detail.value
    );
    this.agendaEvent!.start_time_formatted = this.utils.formatTime(
      ev.detail.value
    );
    this.agendaEvent!.startISO = ev.detail.value;
    this.min_time_ISO_end = ev.detail.value;
    // this.agendaEvent!.day = getDate(parseISO(this.agendaEvent!.startISO));
    // this.agendaEvent!.month = getMonth(parseISO(this.agendaEvent!.startISO));
    // this.agendaEvent!.year = getYear(parseISO(this.agendaEvent!.startISO));
    // this.agendaEvent!.start_date_index =
    //   this.agendaEvent!.day +
    //   '_' +
    //   this.agendaEvent!.month +
    //   '_' +
    //   this.agendaEvent!.year;
    this.agendaEvent!.start_date_day_of_year = getDayOfYear(
      parseISO(this.agendaEvent!.startISO)
    );
    this.agendaEvent!.start_date_year = getYear(
      parseISO(this.agendaEvent!.startISO)
    );

    const refStart = set(parseISO(this.agendaEvent!.startISO), {
      hours: 0,
      minutes: 0,
      seconds: 0,
      milliseconds: 0,
    });

    this.agendaEvent!.ref_start_ISO = formatISO(refStart);
    this.agendaEvent!.start_date_ts = refStart.getTime();

    this.agendaEvent!.endISO = formatISO(
      addHours(new Date(parseISO(ev.detail.value)), 1)
    );

    this.agendaEvent!.end_date_formatted = this.utils.formatISODate(
      this.agendaEvent!.endISO
    );
    this.agendaEvent!.end_time_formatted = this.utils.formatTime(
      this.agendaEvent!.endISO
    );
    const refEnd = set(parseISO(this.agendaEvent!.endISO), {
      hours: 23,
      minutes: 59,
      seconds: 59,
      milliseconds: 999,
    });
    this.agendaEvent!.ref_end_ISO = formatISO(refEnd);
    this.agendaEvent!.end_date_ts = refEnd.getTime();
    this.agendaEvent!.end_date_day_of_year = getDayOfYear(
      parseISO(this.agendaEvent!.endISO)
    );
    this.agendaEvent!.end_date_year = getYear(
      parseISO(this.agendaEvent!.endISO)
    );
    //}

    //Reload members info
    this.membersInfoSubject.next();
  }

  onEndTimeChanged(ev: any) {
    this.endTime = ev.detail.value;
    this.agendaEvent!.end_date_formatted = this.utils.formatDate(
      ev.detail.value
    );
    this.agendaEvent!.end_time_formatted = this.utils.formatTime(
      ev.detail.value
    );
    this.agendaEvent!.endISO = ev.detail.value;
    const refEnd = set(parseISO(this.agendaEvent!.endISO), {
      hours: 23,
      minutes: 59,
      seconds: 59,
      milliseconds: 999,
    });
    this.agendaEvent!.ref_end_ISO = formatISO(refEnd);
    this.agendaEvent!.end_date_ts = refEnd.getTime();
    this.agendaEvent!.end_date_day_of_year = getDayOfYear(
      parseISO(this.agendaEvent!.endISO)
    );
    this.agendaEvent!.end_date_year = getYear(
      parseISO(this.agendaEvent!.endISO)
    );
    console.log('Reload infos');
    //Reload members info
    this.membersInfoSubject.next();
  }

  selectSearchResult(prediction: google.maps.places.AutocompletePrediction) {
    ///WE CAN CONFIGURE MORE COMPLEX FUNCTIONS SUCH AS UPLOAD DATA TO FIRESTORE OR LINK IT TO SOMETHING
    //alert(JSON.stringify(item))
    console.log(prediction);
    this.autocompletePlaceInput.input = prediction.description;
    this.agendaEvent!.place_id = prediction.place_id;
    this.agendaEvent!.place_description = prediction.description;
    this.endPlaceSearch([], false);
  }

  clearAutocomplete() {
    this.autocompletePlaceInput.input = '';
    this.agendaEvent!.place_id = '';
    this.agendaEvent!.place_description = '';
    this.endPlaceSearch([], false);
  }

  private endPlaceSearch(
    places: google.maps.places.AutocompletePrediction[],
    noPlaceFound = places.length === 0
  ) {
    clearTimeout(this.placeTimeout);
    this.isSearching = false;
    this.autocompletePlaces = places;
    this.noPlaceFound = noPlaceFound;
  }

  updateSearchResults() {
    const input = this.autocompletePlaceInput.input;
    // L'adresse tapée est gardée telle quelle, sauf si une suggestion est choisie
    this.agendaEvent!.place_id = '';
    this.agendaEvent!.place_description = (input ?? '').trim();
    if (!input) {
      this.endPlaceSearch([], false);
      return;
    }
    this.isSearching = true;
    this.noPlaceFound = false;
    // Google peut ne jamais répondre (clé refusée, réseau coupé) : on arrête d'attendre
    clearTimeout(this.placeTimeout);
    this.placeTimeout = setTimeout(
      () => this.zone.run(() => this.endPlaceSearch([])),
      5000
    );
    this.searchSubject.next(input);
  }

  private fetchPredictions(input: string) {
    // Champ vidé ou suggestion choisie entre-temps
    if (!this.isSearching) return;
    if (!this.GoogleAutocompleteSvc) {
      if ((window as any).google?.maps?.places) {
        this.GoogleAutocompleteSvc = new google.maps.places.AutocompleteService();
      } else {
        this.endPlaceSearch([]);
        return;
      }
    }
    this.GoogleAutocompleteSvc.getPlacePredictions(
      { input, types: ['geocode', 'establishment'] },
      (predictions) => {
        this.zone.run(() => {
          // Réponse arrivée trop tard : le champ a changé depuis
          if (!this.isSearching || input !== this.autocompletePlaceInput.input) return;
          this.endPlaceSearch(predictions ?? []);
        });
      }
    );
  }

  async takePhotoPrompt() {
    const { filepath } = await this.mediaSvc.takePhotoPrompt({
      firebasePath: environment.firebase_avatar_event_storage_path,
      filename: 'avatar_event_' + this.agendaEvent!.uid + '.jpg',
      allowEditing: false,
    });

    if (filepath) {
      this.agendaEvent!.avatar = filepath;
      if (this.mode === 'edit') {
        this.agendaSvc.saveOrUpdateEvent(this.agendaEvent!);
      }
    }
  }

  getNbMembers() {
    const nbMembers =
      this.agendaEvent!.members_uid.length +
      this.agendaEvent!.members_invited_uid.length;

    if (nbMembers === 0) {
      return '';
    } else if (nbMembers === 1) {
      return '1 participant';
    } else {
      return nbMembers + ' participants';
    }
  }

  getCheckedFriendsUid(checkedFriends: CheckedFriends[]): {
    uids_checked: string[];
    uids_unchecked: string[];
  } {
    const uids_checked: string[] = [];
    const uids_unchecked: string[] = [];
    for (const item of checkedFriends) {
      if (item.isChecked && !item.disable) {
        uids_checked.push(item.friend.friend_uid!);
      }
      if (!item.isChecked && !item.disable) {
        uids_unchecked.push(item.friend.friend_uid!);
      }
    }
    return { uids_checked, uids_unchecked };
  }

  invite(user: AppUserWithEvents) {
    this.isPopoverUserEventsOpen = false;
    if (!user) return;
    this.friendsSvc.invite(user, true).then(() => {
      user.is_my_friend = true;
    });
  }

  onSelectUser(user: AppUserWithEvents, e?: Event) {
    if (user.uid === this.userSvc.userInfo?.uid) return;
    this.selectedUserEvents = user.agendaEvents;
    this.selectedUser = user;
    console.log('get friend status');
    this.selectedUserFriendStatus = this.friendsSvc.getFriendStatus(user.uid);
    this.selectedUserFriendStatusLabel = this.getSelectedFriendStatusLabel(
      this.selectedUserFriendStatus!
    );
    //if (this.selectedUserEvents && this.selectedUserEvents?.length > 0) {
    if (e) this.popoverUserEvents.event = e;
    this.isPopoverUserEventsOpen = true;
    //}
  }

  async onFriendSelected(data: {
    friendSelected: CheckedFriends;
    checkedFriends: CheckedFriends[];
  }) {
    this.tagCheckedFriends(data.checkedFriends);
  }

  async onGroupSelected(checkedFriends: CheckedFriends[]) {
    this.tagCheckedFriends(checkedFriends);
  }

  /** "All in" : sélectionne le groupe ET suggère les 3 meilleures dates. */
  async onAllIn(memberUids: string[]) {
    if (!memberUids || memberUids.length === 0) return;

    this.utils.showLoader();
    let dyspoMap: Map<string, any[]>;
    try {
      dyspoMap = await this.agendaSvc.getGroupDysposForPeriod(memberUids, 30);
    } finally {
      this.utils.hideLoader();
    }

    // ── Analyse : score chaque jour des 30 prochains ─────────────────────────
    interface Suggestion { date: Date; available: number; total: number; label: string; }
    const suggestions: Suggestion[] = [];
    const today = new Date();

    for (let i = 1; i <= 30; i++) {
      const date = addDays(today, i);
      const y = getYear(date);
      const m = getMonth(date); // 0-indexed, same as AgendaDyspoItem
      const d = getDate(date);

      let available = 0;
      for (const uid of memberUids) {
        const items = dyspoMap.get(uid) || [];
        const item = items.find(
          (it: any) => it.year === y && it.month === m && it.day === d
        );
        const status = item?.userDyspo ?? UserDyspoStatus.UNDEFINED;
        if (status === UserDyspoStatus.DYSPO || status === UserDyspoStatus.DYSPOWITHKIDS) {
          available++;
        }
      }

      if (available > 0) {
        const dayName = format(date, 'eeee d MMMM', { locale: fr });
        const emoji = available === memberUids.length ? '🟢' : available >= memberUids.length / 2 ? '🟡' : '🔴';
        suggestions.push({
          date,
          available,
          total: memberUids.length,
          label: `${emoji} ${dayName} — ${available}/${memberUids.length} dyspo`,
        });
      }
    }

    // Top 3 par disponibilité décroissante
    const top3 = suggestions
      .sort((a, b) => b.available - a.available)
      .slice(0, 3);

    if (top3.length === 0) {
      await this.utils.showToastError('Aucune disponibilité commune trouvée sur les 30 prochains jours.');
      return;
    }

    const selectedDate = await chooseInModal(this.modalCtrl, {
      title: `Meilleures dates pour ${memberUids.length} membre${memberUids.length > 1 ? 's' : ''}`,
      icon: 'sparkles-outline',
      options: top3.map((s) => ({ value: s.date, label: s.label })),
    });
    if (!selectedDate || !this.agendaEvent) return;
    // Applique la date tout en conservant l'heure existante
    const currentStart = parseISO(this.agendaEvent.startISO);
    const currentEnd   = parseISO(this.agendaEvent.endISO);
    const duration = currentEnd.getTime() - currentStart.getTime();
    const newStart = set(selectedDate, {
      hours: getHours(currentStart),
      minutes: getMinutes(currentStart),
      seconds: 0,
    });
    this.applyNewStartEnd(newStart, new Date(newStart.getTime() + duration));
  }

  /** Met à jour les dates début/fin de l'événement et recalcule les champs formatés. */
  private applyNewStartEnd(newStart: Date, newEnd: Date) {
    if (!this.agendaEvent) return;
    this.agendaEvent.startISO           = formatISO(newStart);
    this.agendaEvent.endISO             = formatISO(newEnd);
    this.agendaEvent.start_date_ts      = setHours(newStart, 0).getTime();
    this.agendaEvent.end_date_ts        = setHours(newEnd, 23).getTime();
    this.agendaEvent.start_date_formatted = format(newStart, 'eeee d MMMM yyyy', { locale: fr });
    this.agendaEvent.end_date_formatted   = format(newEnd,   'eeee d MMMM yyyy', { locale: fr });
    this.agendaEvent.start_time_formatted = format(newStart, 'HH:mm');
    this.agendaEvent.end_time_formatted   = format(newEnd,   'HH:mm');
    this.agendaEvent.ref_start_ISO        = format(newStart, 'yyyy-MM-dd');
    this.agendaEvent.ref_end_ISO          = format(newEnd,   'yyyy-MM-dd');
    this.agendaEvent.start_date_day_of_year = getDayOfYear(newStart);
    this.agendaEvent.end_date_day_of_year   = getDayOfYear(newEnd);
  }

  async tagCheckedFriends(checkedFriends: CheckedFriends[]) {
    for (let item of checkedFriends) {
      if (item.isChecked && !item.disable) {
        if (
          !this.agendaEvent!.members_invited_uid.includes(
            item.friend.friend_uid!
          )
        ) {
          this.agendaEvent!.members_invited_uid.push(item.friend.friend_uid!);
          this.new_members.push(item.friend.friend_uid!);
          console.log(
            'Push new member ' +
              item.friend.friendFirstname +
              ' ' +
              item.friend.friend_uid
          );
          console.log('New members ', this.new_members);
          const newMember = (
            await this.userSvc.getUserInfos([item.friend.friend_uid!])
          )[0];
          await this.hydrateMemberDysposAndEvents(newMember);
          // Push in members info bar
          this.members.push(newMember);
        }
      }
      if (!item.isChecked && !item.disable) {
        const foundIndex = this.agendaEvent!.members_invited_uid!.findIndex(
          (e) => {
            return e === item.friend.friend_uid!;
          }
        );
        if (foundIndex >= 0) {
          this.agendaEvent!.members_invited_uid.splice(foundIndex, 1);
        }

        //Remove from members info bar
        const foundIndexMembers = this.members.findIndex((e) => {
          return e.uid === item.friend.friend_uid!;
        });
        if (foundIndexMembers >= 0) {
          this.members.splice(foundIndexMembers, 1);
        }

        //Remove from new members
        const foundIndexNewMembers = this.new_members.findIndex((uid) => {
          return uid === item.friend.friend_uid!;
        });

        if (foundIndexNewMembers >= 0) {
          console.log('YES Remove member ' + item.friend.friendFirstname);
          this.new_members.splice(foundIndexNewMembers, 1);
          console.log('New members ', this.new_members);
        }
      }
    }
  }

  private readonly recurrenceOptions: ChoiceOption<AgendaEventRecurrence>[] = [
    { value: AgendaEventRecurrence.ONE, label: '1 fois' },
    { value: AgendaEventRecurrence.DAILY, label: 'Quotidienne' },
    { value: AgendaEventRecurrence.WEEKLY, label: 'Hebdomadaire' },
  ];

  /** Durées proposées : en mois si hebdomadaire, en semaines si quotidienne */
  private get recurrenceDurationOptions(): ChoiceOption<string>[] {
    return this.agendaEvent?.recurrence === AgendaEventRecurrence.WEEKLY
      ? [1, 2, 3, 4, 5, 6].map((m) => ({ value: `${m}`, label: `${m} mois` }))
      : [1, 2, 3, 4].map((s) => ({ value: `${s}`, label: this.getSemaineLabel(s) }));
  }

  get recurrenceLabel(): string {
    return this.recurrenceOptions.find((o) => o.value === this.agendaEvent?.recurrence)?.label ?? '';
  }

  get recurrenceDurationLabel(): string {
    return this.recurrenceDurationOptions.find((o) => o.value === this.agendaEvent?.recurrence_nb)?.label ?? '';
  }

  async chooseRecurrence() {
    const value = await chooseInModal(this.modalCtrl, {
      title: 'Récurrence',
      icon: 'repeat-outline',
      options: this.recurrenceOptions,
      value: this.agendaEvent!.recurrence,
    });
    if (value === undefined || value === this.agendaEvent!.recurrence) return;
    this.agendaEvent!.recurrence = value;
    this.agendaEvent!.recurrence_nb = value === AgendaEventRecurrence.ONE ? '0' : '1';
  }

  async chooseRecurrenceDuration() {
    const value = await chooseInModal(this.modalCtrl, {
      title: 'Pendant',
      icon: 'hourglass-outline',
      options: this.recurrenceDurationOptions,
      value: this.agendaEvent!.recurrence_nb,
    });
    if (value !== undefined) this.agendaEvent!.recurrence_nb = value;
  }

  getSelectedFriendStatusLabel(status: FriendStatus): string {
    let label = '';
    switch (status) {
      case FriendStatus.FRIEND:
        label = 'Vous êtes amis';
        break;
      case FriendStatus.NOFRIEND:
        label = "Vous n'êtes pas amis";
        break;
      case FriendStatus.INVITED:
        label = 'Invitation envoyée';
        break;
      case FriendStatus.SUGGESTED:
        label = 'Invitation reçue';
        break;
    }
    return label;
  }

  getOtherEventLabel(ev: AgendaEvent) {
    // Event long
    if (ev.start_date_day_of_year !== ev.end_date_day_of_year) {
      return (
        format(parseISO(ev.startISO), 'dd MMM HH:mm', { locale: fr }) +
        ' - ' +
        format(parseISO(ev.endISO), 'dd MMM HH:mm', { locale: fr })
      );
    }
    // Event sur une journee
    else {
      return (
        format(parseISO(ev.endISO), 'dd MMM', { locale: fr }) +
        ' ' +
        ev.start_time_formatted +
        ' - ' +
        ev.end_time_formatted
      );
    }
  }

  getIconTypeEvent(): string {
    let path = '';
    if (this.agendaEvent?.type === AgendaEventType.KIDS) {
      path = 'assets/newimg/picto_discussion_kid.png';
    } else if (this.agendaEvent?.type === AgendaEventType.NOKIDS) {
      path = 'assets/newimg/picto_discussion_nokid.png';
    } else if (this.agendaEvent?.type === AgendaEventType.FREE) {
      path = 'assets/newimg/picto_discussion_kidnokid.png';
    }
    return path;
  }

  getSemaineLabel(s: number) {
    if (s > 1) {
      return s + ' semaines';
    } else {
      return s + ' semaine';
    }
  }
}
