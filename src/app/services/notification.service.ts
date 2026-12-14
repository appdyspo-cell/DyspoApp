import { Injectable, NgZone } from '@angular/core';

import {
  AgendaEvent,
  AgendaEventRecurrence,
  AppUser,
  Chatroom,
  DiscussionType,
  NotifSubject,
} from '../models/models';
import { NavigationExtras, Router } from '@angular/router';
import { Functions, httpsCallable } from '@angular/fire/functions';

import {
  Firestore,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import { UserService } from './user.service';
import {
  FirebaseMessaging,
  NotificationActionPerformedEvent,
  NotificationReceivedEvent,
  Notification,
} from '@capacitor-firebase/messaging';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { format, isSameDay, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { flatMap } from 'lodash';
import { AgendaEventInfoComponent } from '../components/agenda-event-info/agenda-event-info.component';
import { WeekendSuggestionComponent } from '../components/weekend-suggestion/weekend-suggestion.component';
import { ModalController, NavController } from '@ionic/angular';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root',
})
export class NotificationService {
  notifications: Notification[] = [];
  uid: any;
  constructor(
    private firestore: Firestore,
    private router: Router,
    private zone: NgZone,
    private functions: Functions,
    private userSvc: UserService,
    private modalCtrl: ModalController,
    private navCtrl: NavController
  ) {}

  async initListeners() {
    if (!this.uid) {
      console.log('NotificationService: uid non défini, initListeners annulé');
      return;
    }
    console.log('NotificationService ---> initListeners');

    let token: string | undefined;
    try {
      const result = await FirebaseMessaging.getToken();
      token = result.token;
    } catch (err) {
      console.log('ERR NotificationService ---> getToken() failed:', err);
      return;
    }

    if (!token) {
      console.log('ERR NotificationService ---> getToken() null');
      return;
    }

    this.registerToken(this.uid, token).catch((err) => console.log('ERR registerToken:', err));

    FirebaseMessaging.addListener(
      'notificationReceived',
      (event: NotificationReceivedEvent) => {
        console.log('notification ' + JSON.stringify(event.notification));
        this.zone.run(() => {
          this.notifications.push(event.notification);
        });
      }
    ).catch((err) => console.log('ERR addListener notificationReceived:', err));

    FirebaseMessaging.addListener(
      'notificationActionPerformed',
      (actionPerformed: NotificationActionPerformedEvent) => {
        try {
          const data = actionPerformed.notification.data as any;
          console.log('data ' + JSON.stringify(data));
          const subject: NotifSubject = data['subject'];
          switch (subject) {
            case NotifSubject.AGENDA_EVENT:
              this.openEvent(data['info']);
              break;
            case NotifSubject.MESSAGE:
              this.goToChat(data['info']);
              break;
            case NotifSubject.INVITE:
              this.goToFriends();
              break;
            case NotifSubject.JOIN_REQUEST:
              this.openEvent(data['info']);
              break;
            case NotifSubject.WEEKEND:
              this.zone.run(() => this.openWeekendSuggestion(data));
              break;
            case NotifSubject.REFERRAL:
              this.zone.run(() => this.navCtrl.navigateForward('/rewards'));
              break;
          }
        } catch (err) {}
      }
    ).catch((err) => console.log('ERR addListener notificationActionPerformed:', err));
  }

  public async initService(uid: string) {
    this.uid = uid;
    // Demander la permission d'abord, puis récupérer le token
    try {
      await FirebaseMessaging.requestPermissions();
    } catch (err) {
      console.log('ERR NotificationService ---> requestPermissions():', err);
    }
    this.initListeners().catch((err) => console.log('ERR initListeners:', err));
  }

  public async registerToken(uid: string, token: string) {
    // BC-06: doc() direct — évite une query getDocs inutile
    if (!uid) return;
    const ref = doc(this.firestore, 'users', uid);
    await updateDoc(ref, { notificationToken: token });
  }

  public async deleteToken(uid: string) {
    // BC-06: doc() direct — évite query + reads inutiles. Nettoyage listeners FCM.
    if (!uid) return;
    try {
      await FirebaseMessaging.removeAllListeners();
    } catch (err) {
      console.log('Erreur removeAllListeners: ' + err);
    }
    const ref = doc(this.firestore, 'users', uid);
    await updateDoc(ref, { notificationToken: '' });
  }

  /** Efface les notifications affichées et la puce de l'icône */
  resetBadgeCount() {
    const platform = Capacitor.getPlatform();
    if (platform === 'web') return;
    // iOS : seul le plugin LocalNotifications remet aussi la puce à zéro
    const plugin = platform === 'ios' ? LocalNotifications : FirebaseMessaging;
    plugin
      .removeAllDeliveredNotifications()
      .catch((err) => console.log('ERR resetBadgeCount:', err));
  }

  async sendInviteFriendNotif(friend_uid: string) {
    if (!this.userSvc.userInfo) return;
    // Send notification
    console.log('Check to send notif or not');

    const q = query(
      collection(this.firestore, 'users'),
      where('uid', '==', friend_uid)
    );
    const querySnapshot = await getDocs(q);
    if (!querySnapshot.empty) {
      const ref = querySnapshot.docs[0].ref;
      const friendUser = querySnapshot.docs[0].data() as AppUser;
      if (
        friendUser.notificationToken &&
        friendUser.appSettings?.friendInvitation
      ) {
        let avatarPath = this.userSvc.userInfo!.avatarPath;

        if (!avatarPath?.startsWith('http')) {
          avatarPath = environment.DEFAULT_AVATAR_FB_PATH;
        }

        const message =
          this.userSvc.userInfo!.firstname +
          ' ' +
          this.userSvc.userInfo!.lastname +
          ' vous a demandé en ami';
        const f = httpsCallable(this.functions, 'test');

        f({
          message,
          subject: NotifSubject.INVITE,
          tokens: [friendUser.notificationToken],
          uids: [friend_uid],
          username:
            this.userSvc.userInfo!.firstname +
            ' ' +
            this.userSvc.userInfo!.lastname,
          avatarPath,
        })
          .then((res) => {
            console.log(res);
          })
          .catch((err) => {
            console.log(err);
          });
      }
    }
  }

  /** Profils des utilisateurs, par lots de 30 (limite Firestore d'une requête « in ») */
  private async getUsersByUids(uids: string[]): Promise<AppUser[]> {
    const lots: string[][] = [];
    for (let i = 0; i < uids.length; i += 30) lots.push(uids.slice(i, i + 30));
    const snaps = await Promise.all(
      lots.map((lot) =>
        getDocs(query(collection(this.firestore, 'users'), where('uid', 'in', lot)))
      )
    );
    return flatMap(snaps, (snap) => snap.docs.map((d) => d.data() as AppUser));
  }

  /** isSeries : création d'un événement récurrent, une seule notification pour toute la série */
  async sendInviteAgendaEvent(uids: string[], agendaEvent: AgendaEvent, isSeries = false) {
    if (!this.userSvc.userInfo) return;
    // Send notification
    console.log('Check to send notif or not');
    uids = uids.filter((uid) => {
      return uid !== this.userSvc.userInfo!.uid;
    });
    const users = await this.getUsersByUids(uids);
    if (users.length > 0) {
      const tokens: string[] = [];
      users.forEach((user) => {
        if (user.appSettings?.eventInvitation && user.notificationToken) {
          tokens.push(user.notificationToken);
        }
      });

      if (tokens.length === 0) return;

      let avatarPath = this.userSvc.userInfo!.avatarPath;
      if (!avatarPath?.startsWith('http')) {
        avatarPath = environment.DEFAULT_AVATAR_FB_PATH;
      }

      const message =
        this.userSvc.userInfo!.firstname +
        ' ' +
        this.userSvc.userInfo!.lastname +
        ' propose un événement ' +
        this.formatInvitMsg(agendaEvent) +
        (isSeries ? this.formatSeriesMsg(agendaEvent) : '');
      const f = httpsCallable(this.functions, 'test');

      f({
        message,
        subject: NotifSubject.AGENDA_EVENT,
        uids,
        tokens,
        info: agendaEvent.uid,
        username:
          this.userSvc.userInfo!.firstname +
          ' ' +
          this.userSvc.userInfo!.lastname,
        avatarPath,
      })
        .then((res) => {
          console.log(res);
        })
        .catch((err) => {
          console.log(err);
        });
    }
  }

  async sendMessageInGroup(event_uid: string, message: string) {
    if (!this.userSvc.userInfo) return;
    // Send notification
    console.log('Check to send notif or not');

    //Get event for real time infos
    // Lecture directe du document : une requête sur la collection est refusée par les règles Firestore
    const snap = await getDoc(doc(this.firestore, 'agenda_events', event_uid));
    if (!snap.exists()) {
      return;
    }
    const agendaEvent: AgendaEvent = snap.data() as AgendaEvent;
    let uids = agendaEvent.members_uid;

    uids = uids.filter((member_uid) => {
      const isOtherId = member_uid !== this.userSvc.userInfo!.uid;
      let isActiveNotifications = false;

      if (member_uid !== this.uid) {
        if (agendaEvent['user_' + member_uid]) {
          const chatroom = agendaEvent['user_' + member_uid] as Chatroom;
          isActiveNotifications = chatroom.isNotifications;
        }
      }

      return isOtherId && isActiveNotifications;
    });

    if (uids.length === 0) {
      console.log('No notif to send');
      return;
    }
    const users = await this.getUsersByUids(uids);
    if (users.length > 0) {
      const tokens: string[] = [];
      users.forEach((user) => {
        if (user.appSettings?.receiveNotification && user.notificationToken) {
          console.log('Send notif to', user.firstname);
          tokens.push(user.notificationToken);
        }
      });

      if (tokens.length === 0) return;

      let avatarPath = this.userSvc.userInfo!.avatarPath;
      if (!avatarPath?.startsWith('http')) {
        avatarPath = environment.DEFAULT_AVATAR_FB_PATH;
      }

      const f = httpsCallable(this.functions, 'test');
      f({
        message,
        subject: NotifSubject.MESSAGE,
        uids,
        tokens,
        info: agendaEvent.uid,
        username: agendaEvent.title!,
        avatarPath,
      })
        .then((res) => {
          console.log(res);
        })
        .catch((err) => {
          console.log(err);
        });
    }
  }

  private formatSeriesMsg(agendaEvent: AgendaEvent): string {
    return agendaEvent.recurrence === AgendaEventRecurrence.DAILY
      ? ', puis chaque jour'
      : ', puis chaque semaine';
  }

  formatInvitMsg(agendaEvent: AgendaEvent): string {
    if (isSameDay(agendaEvent.start_date_ts, agendaEvent.end_date_ts)) {
      const display_date_1 =
        'le ' +
        format(parseISO(agendaEvent.startISO), 'iii dd MMM', {
          locale: fr,
        }) +
        ' à ' +
        format(parseISO(agendaEvent.startISO), 'HH:mm', {
          locale: fr,
        });
      return display_date_1;
    } else {
      const display_date_1 =
        'du ' +
        format(parseISO(agendaEvent.startISO), 'iii dd MMM HH:mm', {
          locale: fr,
        });
      const display_date_2 =
        'au ' +
        format(parseISO(agendaEvent.endISO), 'iii dd MMM HH:mm', {
          locale: fr,
        });
      return display_date_1 + ' ' + display_date_2;
    }
  }

  /**
   * Suggestion du jeudi : ouvre la page « Ce week-end » (choix du jour, des amis
   * et d'une idée), qui mène ensuite à la création d'événement pré-remplie.
   */
  async openWeekendSuggestion(data: any) {
    const modal = await this.modalCtrl.create({
      component: WeekendSuggestionComponent,
      componentProps: { preferredIso: String(data?.['info'] || '') },
    });
    await modal.present();
  }

  /** Paramètres : calcule ma suggestion du week-end et me l'envoie (pour essayer) */
  async previewWeekendSuggestion(): Promise<{ sent: boolean; reason?: string; title?: string; body?: string }> {
    const f = httpsCallable(this.functions, 'previewWeekendSuggestion');
    const res = await f({});
    return res.data as any;
  }

  goToFriends() {
    const navigationExtras: NavigationExtras = {
      state: {
        isFromNotif: true,
      },
    };
    this.navCtrl.navigateForward('/friends', navigationExtras);
  }

  async goToChat(agendaEventUid: string) {
    const docSnap = await getDoc(
      doc(this.firestore, `agenda_events/`, agendaEventUid)
    );
    if (docSnap.exists()) {
      const eventFetched = docSnap.data() as AgendaEvent;
      const navigationExtras: NavigationExtras = {
        state: {
          agendaEvent: eventFetched,
          discussionType: DiscussionType.ACTIVE,
        },
      };
      this.navCtrl.navigateForward('/group-chatting', navigationExtras);
    }
  }

  async openEvent(agendaEventUid: any) {
    const docSnap = await getDoc(
      doc(this.firestore, `agenda_events/`, agendaEventUid)
    );
    if (docSnap.exists()) {
      const eventFetched = docSnap.data() as AgendaEvent;
      const modal = await this.modalCtrl.create({
        component: AgendaEventInfoComponent,
        componentProps: {
          agendaEvent: eventFetched,
          // Invitation seulement si je ne suis pas encore participant (demande acceptée, admin…)
          isInvitation: !eventFetched.members_uid?.includes(this.uid),
          isMulti: eventFetched.is_multi,
        },
      });
      modal.present();

      const { data, role } = await modal.onWillDismiss();

      console.log(data);
      if (role === 'confirm') {
      }
    }
  }
}
