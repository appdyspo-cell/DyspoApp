import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { ReferralService } from 'src/app/services/referral.service';
import { Subject } from 'rxjs';
import { skip, take, takeUntil } from 'rxjs/operators';

import { cloneDeep } from 'lodash';
import {
  AgendaEvent,
  CheckedFriends,
  Friend,
  FriendDyspo,
  FriendGroup,
  FriendStatus,
  UserDyspoStatus,
  AgendaEventType,
} from 'src/app/models/models';
import { FriendSelectionType } from 'src/app/pages/agenda/create-event/create-event.page';
import { AgendaService } from 'src/app/services/agenda.service';
import { FriendsService } from 'src/app/services/friends.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

@Component({
    selector: 'app-friends-selector',
    templateUrl: './friends-selector.component.html',
    styleUrls: ['./friends-selector.component.scss'],
    standalone: false
})
export class FriendsSelectorComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();
  selectedFriend: CheckedFriends | undefined;

  @Input() agendaEvent!: AgendaEvent;
  @Input() startTime!: any;
  @Input() endTime!: any;
  @Input() mode!: any;
  @Output() friendSelected = new EventEmitter<{
    friendSelected: CheckedFriends;
    checkedFriends: CheckedFriends[];
  }>();
  @Output() groupSelected = new EventEmitter<CheckedFriends[]>();
  @Output() allInSelected = new EventEmitter<string[]>();

  @ViewChild('popoverConfirmInvitEvent') popoverConfirmInvitEvent: any;

  UserDyspoStatus = UserDyspoStatus;
  isPopoverConfirmInvitEventOpen = false;
  selectedUserEvents: AgendaEvent[] | undefined;
  friendSelectionType = FriendSelectionType;
  selectSegment = FriendSelectionType.FRIENDS;
  friends: Friend[] = [];
  inputSearch = '';
  checkedFriends: CheckedFriends[] = [];
  friendGroups: FriendGroup[] = [];

  uid!: string;
  friendDyspos: FriendDyspo[] = [];
  level = 0;
  friendsAlreadyInvited!: string[];
  isInit = false;
  dispalyByDyspo = true;
  friendSearchTerm = '';
  checkedFriendsDyspo: CheckedFriends[] = [];
  checkedFriendsNoDyspo: CheckedFriends[] = [];
  checkedFriendsDyspoWithKids: CheckedFriends[] = [];
  checkedFriendsDyspoUndefined: CheckedFriends[] = [];

  constructor(
    private referralSvc: ReferralService,
    private friendsSvc: FriendsService,
    private agendaSvc: AgendaService,
    private userSvc: UserService,
    public utils: UtilsService,
    private changeDetectorRef: ChangeDetectorRef
  ) {}

  resetDyspos() {
    this.checkedFriendsDyspo = [];
    this.checkedFriendsDyspoUndefined = [];
    this.checkedFriendsDyspoWithKids = [];
    this.checkedFriends = [];
    this.checkedFriendsNoDyspo = [];
  }

  async ngOnChanges(changes: SimpleChanges) {
    if (!this.isInit) return;
    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
    this.checkedFriends = [];
    console.log('on changes ev', this.agendaEvent);
    this.resetDyspos();
    this.utils.showLoader();
    await this.fillCheckedFriends(true);
    this.utils.hideLoader();
    this.friendGroups.forEach(async (group) => {
      group.checked_friends = this.checkedFriends.filter((checkedFriend) => {
        return group.members_uid.includes(checkedFriend.friend.friend_uid!);
      });
    });
  }

  async ngOnInit() {
    this.isInit = true;
    this.uid = this.userSvc.userInfo?.uid!;
    this.friendsAlreadyInvited = this.agendaEvent.members_uid.concat(
      this.agendaEvent.members_invited_uid
    );

    if (this.friendsSvc.friends.length > 0) {
      await this.initFriendsList(this.friendsSvc.friends);
    } else {
      // Pas encore de cache local Firestore : on attend le premier snapshot
      this.friendsSvc.friends$
        .pipe(skip(1), take(1), takeUntil(this.destroy$))
        .subscribe(async (allFriends) => {
          await this.initFriendsList(allFriends);
        });
    }
  }

  private async initFriendsList(allFriends: Friend[]) {
    this.friends = cloneDeep(allFriends).filter(
      (f) => f.friend_status === FriendStatus.FRIEND
    );
    this.friendGroups = cloneDeep(this.friendsSvc.friendGroups);
    this.checkedFriends = [];
    this.resetDyspos();

    await this.fillCheckedFriends();

    this.friendGroups.forEach((group) => {
      group.checked_friends = this.checkedFriends.filter((cf) =>
        group.members_uid.includes(cf.friend.friend_uid!)
      );
    });

    this.changeDetectorRef.markForCheck();
    this.changeDetectorRef.detectChanges();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  async fillCheckedFriends(fromChanges = false) {
    const friendsToCheck = this.agendaEvent.members_uid.concat(
      this.agendaEvent.members_invited_uid
    );

    const friendUids = this.friends.map((f) => f.friend_uid!);
    
    // Fetch all dyspos at once
    let allDyspos: FriendDyspo[] = [];
    if (friendUids.length > 0) {
      allDyspos = await this.agendaSvc.getDyspos(friendUids, this.agendaEvent);
    }
    const dyspoMap = new Map<string, UserDyspoStatus>();
    allDyspos.forEach((d) => dyspoMap.set(d.friend_uid, d.friend_dyspo));

    // Fetch all events in parallel — catch per-friend to survive missing Firestore index
    const fetchEventsPromises = this.friends.map((friend) =>
      this.agendaSvc.getUserAgendaEvents(friend.friend_uid!, this.agendaEvent)
        .catch(() => ({ uid: friend.friend_uid!, agendaEvents: [], day: 0, month: 0, year: 0 } as any))
    );
    const allEvents = await Promise.all(fetchEventsPromises);

    this.friends.forEach((friend, index) => {
      const dyspoStatus = dyspoMap.get(friend.friend_uid!) || UserDyspoStatus.UNDEFINED;
      const events = allEvents[index];

      this.checkedFriends.push({
        friend,
        isChecked: friendsToCheck.includes(friend.friend_uid!),
        isCheckedPending: false,
        disable: this.friendsAlreadyInvited.includes(friend.friend_uid!),
        dyspo: dyspoStatus,
        agendaEvents: events.agendaEvents,
      });
    });

    // Sort by dyspo
    this.checkedFriendsDyspo = this.checkedFriends.filter((checkedFriend) => {
      return checkedFriend.dyspo === UserDyspoStatus.DYSPO;
    });

    this.checkedFriendsNoDyspo = this.checkedFriends.filter((checkedFriend) => {
      return checkedFriend.dyspo === UserDyspoStatus.NODYSPO;
    });

    this.checkedFriendsDyspoWithKids = this.checkedFriends.filter(
      (checkedFriend) => {
        return checkedFriend.dyspo === UserDyspoStatus.DYSPOWITHKIDS;
      }
    );

    this.checkedFriendsDyspoUndefined = this.checkedFriends.filter(
      (checkedFriend) => {
        return checkedFriend.dyspo === UserDyspoStatus.UNDEFINED;
      }
    );

    return this.checkedFriends;
  }

  /**
   * Ordre d'affichage des amis selon le type d'événement choisi :
   * - Kid(s)         : avec enfants, dyspo, pas dyspo, non renseigné
   * - NoKid(s)       : dyspo (sans enfants), avec enfants, pas dyspo, non renseigné
   * - Avec ou sans   : dyspo, avec enfants, pas dyspo, non renseigné
   */
  sectionOrder(status?: UserDyspoStatus): number {
    const kidsFirst = this.agendaEvent?.type === AgendaEventType.KIDS;
    switch (status) {
      case UserDyspoStatus.DYSPOWITHKIDS:
        return kidsFirst ? 1 : 2;
      case UserDyspoStatus.DYSPO:
        return kidsFirst ? 2 : 1;
      case UserDyspoStatus.NODYSPO:
        return 3;
      default:
        return 4;
    }
  }

  segmentChanged(ev: any) {
    ev.stopPropagation();
  }

  onClick(checkedFriend: CheckedFriends, $event: Event) {
    $event.stopPropagation();
    if (checkedFriend.disable) return;
    this.selectedFriend = checkedFriend;
    if (checkedFriend.isChecked) {
      this.selectedFriend.isChecked = false;
      this.friendSelected.emit({
        friendSelected: this.selectedFriend!,
        checkedFriends: this.checkedFriends,
      });
    } else {
      // Check if some events
      if (this.selectedFriend.agendaEvents.length > 0) {
        this.popoverConfirmInvitEvent.event = $event;
        this.isPopoverConfirmInvitEventOpen = true;
      } else {
        this.selectedFriend.isChecked = true;
        this.friendSelected.emit({
          friendSelected: this.selectedFriend!,
          checkedFriends: this.checkedFriends,
        });
      }
    }
  }

  confirmInviteToEvent() {
    if (!this.selectedFriend) return;
    this.isPopoverConfirmInvitEventOpen = false;
    this.selectedFriend.isChecked = true;
    this.friendSelected.emit({
      friendSelected: this.selectedFriend!,
      checkedFriends: this.checkedFriends,
    });
  }

  addGroup(group: FriendGroup, $event: Event) {
    $event.stopPropagation();
    this.checkedFriends.forEach((item) => {
      if (group.members_uid.includes(item.friend.friend_uid!)) {
        item.isChecked = true;
      }
    });
    this.groupSelected.emit(this.checkedFriends);
  }

  allIn(group: FriendGroup, $event: Event) {
    $event.stopPropagation();
    // Sélectionne tous les membres du groupe
    this.checkedFriends.forEach((item) => {
      if (group.members_uid.includes(item.friend.friend_uid!)) {
        item.isChecked = true;
      }
    });
    this.groupSelected.emit(this.checkedFriends);
    // Émet les UIDs pour la suggestion IA de dates
    this.allInSelected.emit(group.members_uid);
  }

  getDelayClass(index: number): string {
    if (index <= 11) {
      return 'animated delay_' + index;
    } else {
      return 'animated delay_12';
    }
  }

  // showAgenda(friend: AppUser, event: any) {
  //   event.stopPropagation();
  //   //this.utils.showModalPage(AmiFicheComponent, {friendListDoc: friend, userData: friend.userData});
  //   const navigationExtras: NavigationExtras = {
  //     state: {
  //       friend,
  //     },
  //   };
  //   this.level = 1;
  //   this.myNav.push(AgendaPage, { friend });

  //   //this.navCtrl.navigateForward('agenda/friend', navigationExtras);
  // }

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

  matchesSearch(cf: CheckedFriends): boolean {
    if (!this.friendSearchTerm.trim()) return true;
    const term = this.friendSearchTerm.toLowerCase();
    const first = cf.friend.userData?.firstname?.toLowerCase() ?? '';
    const last = cf.friend.userData?.lastname?.toLowerCase() ?? '';
    return first.includes(term) || last.includes(term);
  }

  /** Catégorie affichée seulement si au moins un ami correspond à la recherche */
  hasSearchResults(list: CheckedFriends[]): boolean {
    return list.some((cf) => this.matchesSearch(cf));
  }

  groupFriendsByDyspo() {
    this.dispalyByDyspo = !this.dispalyByDyspo;
  }

  async inviteBySMS() {
    let link = 'https://dyspo.app';
    try {
      link = (await this.referralSvc.getMyReferral()).url;
    } catch {}
    const eventName = this.agendaEvent?.title ? `"${this.agendaEvent.title}"` : "un événement";
    const dateStr = this.agendaEvent?.start_date_formatted || "";
    const timeStr = this.agendaEvent?.start_time_formatted || "";
    const message = `Salut ! Je t'invite à ${eventName} le ${dateStr} à ${timeStr} sur l'application Dyspo. Inscris-toi avec mon lien pour nous rejoindre : ${link}`;
    
    // Ouvre l'application SMS native avec le message pré-rempli
    window.open(`sms:?body=${encodeURIComponent(message)}`, '_system');
  }
}
