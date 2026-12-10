import { ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { NavigationExtras } from '@angular/router';
import { addDays, format, isSameDay } from 'date-fns';
import { fr } from 'date-fns/locale';
import { AgendaEvent, Friend, FriendStatus, UserDyspoStatus } from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { FriendsService } from 'src/app/services/friends.service';
import { UserService } from 'src/app/services/user.service';
import { environment } from 'src/environments/environment';

interface WeekendFriend {
  uid: string;
  firstname: string;
  avatarPath: string;
  status: UserDyspoStatus;
  sameAsMe: boolean;
}

interface WeekendDay {
  date: Date;
  label: string;
  myStatus: UserDyspoStatus;
  myEvents: AgendaEvent[];
  friends: WeekendFriend[];
}

interface QuickIdea {
  label: string;
  icon: string;
  /** Heure de début HH:mm (absente pour « Autre » : heure par défaut de la création) */
  start?: string;
  hours?: number;
  /** « Autre » : ne pré-remplit pas le titre */
  noTitle?: boolean;
}

/** Idées sans enfants */
const IDEAS_ADULTS: QuickIdea[] = [
  { label: 'Apéro', icon: 'beer-outline', start: '19:00', hours: 2 },
  { label: 'Resto', icon: 'restaurant-outline', start: '20:00', hours: 3 },
  { label: 'Concert', icon: 'musical-notes-outline', start: '20:30', hours: 3 },
  { label: 'Expo', icon: 'color-palette-outline', start: '14:00', hours: 3 },
  { label: 'Rando', icon: 'trail-sign-outline', start: '10:00', hours: 6 },
  { label: 'Autre', icon: 'ellipsis-horizontal-outline', noTitle: true },
];

/** Idées avec enfants */
const IDEAS_KIDS: QuickIdea[] = [
  { label: 'Parc', icon: 'leaf-outline', start: '14:00', hours: 3 },
  { label: 'Musée', icon: 'library-outline', start: '14:00', hours: 3 },
  { label: 'Ciné', icon: 'film-outline', start: '14:00', hours: 2 },
  { label: 'Sport', icon: 'football-outline', start: '10:00', hours: 2 },
  { label: 'Goûter', icon: 'ice-cream-outline', start: '16:00', hours: 3 },
  { label: 'Autre', icon: 'ellipsis-horizontal-outline', noTitle: true },
];

/**
 * Page « Ce week-end » ouverte par la suggestion du jeudi : choix du jour,
 * des amis dyspo, d'une idée rapide, puis création de l'événement pré-rempli.
 */
@Component({
  selector: 'app-weekend-suggestion',
  templateUrl: './weekend-suggestion.component.html',
  styleUrls: ['./weekend-suggestion.component.scss'],
  standalone: false,
})
export class WeekendSuggestionComponent implements OnInit {
  /** Jour proposé par la notification (yyyy-MM-dd), sélectionné à l'ouverture */
  @Input() preferredIso = '';

  UserDyspoStatus = UserDyspoStatus;
  loading = true;
  days: WeekendDay[] = [];
  dayIndex = 0;
  selected = new Set<string>();
  defaultAvatar = environment.DEFAULT_AVATAR;

  ideas: QuickIdea[] = IDEAS_ADULTS;
  idea: QuickIdea = IDEAS_ADULTS[0];

  constructor(
    private modalCtrl: ModalController,
    private navCtrl: NavController,
    private agendaSvc: AgendaService,
    private friendsSvc: FriendsService,
    private userSvc: UserService,
    private cdr: ChangeDetectorRef
  ) {}

  get day(): WeekendDay | undefined {
    return this.days[this.dayIndex];
  }

  async ngOnInit() {
    const myUid = this.userSvc.userInfo?.uid;
    if (!myUid) return;

    // Samedi et dimanche à venir (aujourd'hui compris si on est samedi ; dimanche → aujourd'hui seul)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const wd = today.getDay();
    const dates =
      wd === 0 ? [today] : [addDays(today, (6 - wd + 7) % 7), addDays(today, ((6 - wd + 7) % 7) + 1)];

    const friends = this.friendsSvc.friends.filter((f) => f.friend_status === FriendStatus.FRIEND);
    const friendUids = friends.map((f) => f.friend_uid || f.uid).filter((u): u is string => !!u);

    this.days = await Promise.all(
      dates.map(async (date) => {
        const statuses = await this.agendaSvc.getDysposForDate([myUid, ...friendUids], date);
        const myStatus = statuses.get(myUid) ?? UserDyspoStatus.UNDEFINED;
        const available = (s?: UserDyspoStatus) =>
          s === UserDyspoStatus.DYSPO || s === UserDyspoStatus.DYSPOWITHKIDS;
        const dayFriends: WeekendFriend[] = friends
          .map((f: Friend) => {
            const uid = (f.friend_uid || f.uid)!;
            const status = statuses.get(uid) ?? UserDyspoStatus.UNDEFINED;
            return {
              uid,
              firstname: f.userData?.firstname || (f as any).friendFirstname || 'Ami',
              avatarPath: f.userData?.avatarPath || this.defaultAvatar,
              status,
              sameAsMe: available(myStatus) && status === myStatus,
            };
          })
          .filter((f) => available(f.status))
          // Même statut que moi en premier, puis ordre alphabétique
          .sort((a, b) => Number(b.sameAsMe) - Number(a.sameAsMe) || a.firstname.localeCompare(b.firstname, 'fr'));
        const myEvents = this.agendaSvc.agendaEvents.filter(
          (e) => isSameDay(e.start_date_ts, date) && e.status !== 'DELETED'
        );
        return {
          date,
          label: format(date, 'EEEE d', { locale: fr }).replace(/^./, (c) => c.toUpperCase()),
          myStatus,
          myEvents,
          friends: dayFriends,
        };
      })
    );

    // Jour de la notification, sinon celui où le plus d'amis ont le même statut que moi
    const preferred = this.days.findIndex((d) => format(d.date, 'yyyy-MM-dd') === this.preferredIso);
    if (preferred >= 0) {
      this.dayIndex = preferred;
    } else {
      const score = (d: WeekendDay) => d.friends.filter((f) => f.sameAsMe).length;
      this.dayIndex = this.days.reduce((best, d, i) => (score(d) > score(this.days[best]) ? i : best), 0);
    }
    this.resetForDay();
    this.loading = false;
    this.cdr.detectChanges();
  }

  /** Changement de jour : personne n'est coché, idées adaptées (avec ou sans enfants) */
  private resetForDay() {
    const d = this.day;
    if (!d) return;
    this.selected = new Set();
    this.ideas = this.isKidsDay(d) ? IDEAS_KIDS : IDEAS_ADULTS;
    this.idea = this.ideas[0];
  }

  /** Avec enfants si je suis dyspo avec kids ; si je n'ai rien indiqué, selon la majorité des amis libres */
  isKidsDay(d: WeekendDay): boolean {
    if (d.myStatus === UserDyspoStatus.DYSPOWITHKIDS) return true;
    if (d.myStatus === UserDyspoStatus.DYSPO) return false;
    const kids = d.friends.filter((f) => f.status === UserDyspoStatus.DYSPOWITHKIDS).length;
    return kids > d.friends.length - kids;
  }

  selectDay(i: number) {
    this.dayIndex = i;
    this.resetForDay();
  }

  toggle(uid: string) {
    this.selected.has(uid) ? this.selected.delete(uid) : this.selected.add(uid);
  }

  countLabel(d: WeekendDay): string {
    const n = this.sameCount(d) || d.friends.length;
    const kids = this.isKidsDay(d) ? ' with kids' : '';
    if (n === 0) return `aucun ami dyspo${kids}`;
    return `${n} ami${n > 1 ? 's' : ''} dyspo${kids}`;
  }

  sameCount(d: WeekendDay): number {
    return d.friends.filter((f) => f.sameAsMe).length;
  }

  get createLabel(): string {
    const n = this.selected.size;
    const what = this.idea.noTitle ? 'un événement' : `« ${this.idea.label} »`;
    if (n === 0) return `Créer ${what}`;
    return `Créer ${what} avec ${n} ami${n > 1 ? 's' : ''}`;
  }

  close() {
    this.modalCtrl.dismiss();
  }

  async create() {
    const d = this.day;
    if (!d) return;
    const kids = this.isKidsDay(d);
    const navigationExtras: NavigationExtras = {
      state: {
        tsDate: d.date.getTime(),
        is_multi: true,
        is_kids: kids,
        preInvitedUids: Array.from(this.selected),
        title: this.idea.noTitle ? '' : this.idea.label,
        startTime: this.idea.start,
        durationHours: this.idea.hours,
      },
    };
    await this.modalCtrl.dismiss();
    this.navCtrl.navigateForward('/agenda/me/create-event/new', navigationExtras);
  }
}
