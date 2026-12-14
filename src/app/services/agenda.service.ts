import { Injectable } from '@angular/core';
import {
  AgendaDyspoItem,
  AgendaEvent,
  AgendaEventRecurrence,
  AgendaEventStatus,
  AgendaEventType,
  AppUser,
  Chatroom,
  CrudFBAction,
  FriendDyspo,
  HolidaysEvent,
  UserAgendaEventsByDay,
  UserDyspoStatus,
} from '../models/models';
import {
  Firestore,
  collection,
  getCountFromServer,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  add,
  addMonths,
  formatISO,
  getDate,
  getDayOfYear,
  getHours,
  getMonth,
  getYear,
  isBefore,
  parseISO,
  set,
  setDate,
  setHours,
} from 'date-fns';
import { UtilsService } from './utils.service';
import { cloneDeep } from 'lodash';

@Injectable({
  providedIn: 'root',
})
export class AgendaService {
  private uid!: string;
  public agendaEvents: AgendaEvent[] = [];
  public agendaEventInvitations: AgendaEvent[] = [];
  public pendingDeepLinkEventUid: string | null = null;
  public holidays: HolidaysEvent[] = [];
  public agendaEventsSubject = new BehaviorSubject<AgendaEvent[]>([]);
  public agendaEventInvitationsSubject = new BehaviorSubject<AgendaEvent[]>([]);
  public agendaDyspos: AgendaDyspoItem[] = [];
  public agendaDysposSubject = new BehaviorSubject<{
    action: 'MODIFIED' | 'ADDED' | 'REMOVED';
    items: AgendaDyspoItem[];
  }>({ action: 'ADDED', items: [] });
  public holidaysSubject = new BehaviorSubject<{
    action: 'MODIFIED' | 'ADDED' | 'REMOVED';
    items: HolidaysEvent[];
  }>({ action: 'ADDED', items: [] });

  public agendaEvents$!: Observable<AgendaEvent[]>;
  public agendaEventInvitations$!: Observable<AgendaEvent[]>;
  public agendaDyspos$!: Observable<{
    action: 'MODIFIED' | 'ADDED' | 'REMOVED';
    items: AgendaDyspoItem[];
  }>;
  public holidays$!: Observable<{
    action: 'MODIFIED' | 'ADDED' | 'REMOVED';
    items: HolidaysEvent[];
  }>;
  public isModified = false;
  eventsOnSnapshotCancel!: import('@angular/fire/firestore').Unsubscribe;
  eventInvitationsOnSnapshotCancel!: import('@angular/fire/firestore').Unsubscribe;
  dysposOnSpnashotCancel!: import('@angular/fire/firestore').Unsubscribe;
  holidaysOnSnapshotCancel!: import('@angular/fire/firestore').Unsubscribe;

  constructor(private firestore: Firestore, private utils: UtilsService) {
    this.agendaEvents$ = this.agendaEventsSubject.asObservable();
    this.agendaEventInvitations$ =
      this.agendaEventInvitationsSubject.asObservable();
    this.agendaDyspos$ = this.agendaDysposSubject.asObservable();
    this.holidays$ = this.holidaysSubject.asObservable();
  }

  initService(uid: string) {
    console.log('Init Agenda Service...');
    this.uid = uid;
    const that = this;
    this.agendaEvents = [];
    this.agendaEventInvitations = [];
    this.agendaDyspos = [];

    const agendaEventsCollectionRef = collection(
      this.firestore,
      `agenda_events/`
    );

    const queryAgendaEvents = query(
      agendaEventsCollectionRef,
      where('members_uid', 'array-contains', uid)
    );
    const queryAgendaEventInvitations = query(
      agendaEventsCollectionRef,
      where('members_invited_uid', 'array-contains', uid)
    );

    const agendaDysposCollectionRef = collection(
      this.firestore,
      `agenda_dyspos/${uid}/dyspo_list`
    );

    const holidaysCollectionRef = collection(this.firestore, `holidays`);

    this.eventsOnSnapshotCancel = onSnapshot(queryAgendaEvents, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'modified') {
          const agendaEventModified = change.doc.data() as AgendaEvent;

          const foundIndex = this.agendaEvents.findIndex(
            (elt) => elt.uid === agendaEventModified.uid
          );
          if (foundIndex >= 0) {
            this.agendaEvents[foundIndex] = agendaEventModified;
            this.agendaEventsSubject.next(this.agendaEvents);
          }
        }
        if (change.type === 'added') {
          const agendaEventAdded = change.doc.data() as AgendaEvent;
          agendaEventAdded.uid = change.doc.id;
          const foundIndex = this.agendaEvents.findIndex(
            (elt) => elt.uid === agendaEventAdded.uid
          );
          if (foundIndex >= 0) {
            //Do nothing
          } else {
            const agendaEvent = change.doc.data() as AgendaEvent;
            agendaEvent.uid = change.doc.id;

            this.agendaEvents.push(agendaEvent);
            this.agendaEventsSubject.next(this.agendaEvents);
          }
        }
        if (change.type === 'removed') {
          const agendaEventRemoved = change.doc.data() as AgendaEvent;
          agendaEventRemoved.uid = change.doc.id;
          const foundIndex = this.agendaEvents.findIndex(
            (elt) => elt.uid === agendaEventRemoved.uid
          );
          if (foundIndex >= 0) {
            this.agendaEvents.splice(foundIndex, 1);
          }
          this.agendaEventsSubject.next(this.agendaEvents);
        }
      });
    });

    // Invitation evenement
    this.eventInvitationsOnSnapshotCancel = onSnapshot(
      queryAgendaEventInvitations,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          const invitFetched = change.doc.data() as AgendaEvent;
          let foundIndex = this.agendaEventInvitations.findIndex((elt) => {
            return elt.uid === invitFetched.uid;
          });
          if (change.type === 'modified' && foundIndex > -1) {
            this.agendaEventInvitations[foundIndex] = invitFetched;
          }
          if (change.type === 'added' && foundIndex < 0) {
            this.agendaEventInvitations.push(invitFetched);
          }
          if (change.type === 'removed') {
            const invitRemoved = change.doc.data() as AgendaEvent;
            invitRemoved.uid = change.doc.id;
            const foundIndex = this.agendaEventInvitations.findIndex(
              (elt) => elt.uid === invitRemoved.uid
            );
            if (foundIndex >= 0) {
              this.agendaEventInvitations.splice(foundIndex, 1);
            }
          }
          this.agendaEventInvitationsSubject.next(this.agendaEventInvitations);
        });
      }
    );

    //Dyspos
    this.dysposOnSpnashotCancel = onSnapshot(
      agendaDysposCollectionRef,
      (snapshot) => {
        // Traiter tous les changements du snapshot en une passe, puis émettre une
        // seule fois — évite d'appeler tagCalendarUserDyspoData() 365× lors d'un
        // applyCustodySchedule (batch de 365 writes).
        let emitAction: 'MODIFIED' | 'ADDED' | 'REMOVED' | null = null;
        snapshot.docChanges().forEach((change) => {
          const agendaDyspoFetched = change.doc.data() as AgendaDyspoItem;
          let foundItem = this.agendaDyspos.find((elt) => {
            return elt.time === agendaDyspoFetched.time;
          });
          if (change.type === 'modified' && foundItem) {
            foundItem.userDyspo = agendaDyspoFetched.userDyspo;
            emitAction = 'MODIFIED';
          }
          if (change.type === 'added' && !foundItem) {
            this.agendaDyspos.push(agendaDyspoFetched);
            emitAction = emitAction ?? 'ADDED';
          }
          if (change.type === 'removed') {
            const foundIndex = this.agendaDyspos.findIndex(
              (elt) => elt.time === agendaDyspoFetched.time
            );
            if (foundIndex >= 0) {
              this.agendaDyspos.splice(foundIndex, 1);
            }
            emitAction = emitAction ?? 'REMOVED';
          }
        });
        if (emitAction) {
          this.agendaDysposSubject.next({
            action: emitAction,
            items: this.agendaDyspos,
          });
        }
      }
    );

    //Holidays
    this.holidaysOnSnapshotCancel = onSnapshot(
      holidaysCollectionRef,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          const holidaysFetched = change.doc.data() as HolidaysEvent;

          const foundIndex = this.holidays.findIndex(
            (elt) => elt.uid === holidaysFetched.uid
          );
          if (change.type === 'modified' && foundIndex > -1) {
            this.holidays[foundIndex] = holidaysFetched;
            this.holidaysSubject.next({
              action: 'MODIFIED',
              items: this.holidays,
            });
          }
          if (change.type === 'added' && foundIndex === -1) {
            this.holidays.push(holidaysFetched);
            this.holidaysSubject.next({
              action: 'ADDED',
              items: this.holidays,
            });
          }
          if (change.type === 'removed') {
            if (foundIndex >= 0) {
              this.holidays.splice(foundIndex, 1);
            }
            this.holidaysSubject.next({
              action: 'REMOVED',
              items: this.holidays,
            });
          }
        });
      }
    );
  }

  async saveOrUpdateEvent(agendaEvent: AgendaEvent, saveRecurrences = false) {
    //Evt RECURRENT
    if (
      saveRecurrences &&
      agendaEvent.recurrence !== AgendaEventRecurrence.ONE
    ) {
      const batch = writeBatch(this.firestore);
      let docRef = doc(this.firestore, `agenda_events/`, agendaEvent.uid!);

      // Add original event
      batch.set(docRef, agendaEvent);

      let addPeriod;

      if (agendaEvent.recurrence === AgendaEventRecurrence.DAILY) {
        addPeriod = 1;
      } else {
        addPeriod = 7;
      }

      let nextCloneDateStart = add(parseISO(agendaEvent.startISO), {
        days: addPeriod,
      });
      let nextCloneDateEnd = add(parseISO(agendaEvent.endISO), {
        days: addPeriod,
      });

      // Limite stricte de la récurrence à 1 an maximum pour protéger la base de données
      const maxEndDate = add(parseISO(agendaEvent.startISO), { years: 1 });
      let chosenEndDate = parseISO(agendaEvent.recurrence_end_ISO!);
      if (isBefore(maxEndDate, chosenEndDate)) {
        chosenEndDate = maxEndDate;
      }

      let cloneIsBeforeRecEndDate = isBefore(
        nextCloneDateStart,
        chosenEndDate
      );

      let recId = new Date().getTime();
      let operationsCount = 1; // 1 correspond à l'événement original déjà mis dans le batch
      let batches = [batch];
      let currentBatchIndex = 0;

      while (cloneIsBeforeRecEndDate) {
        recId++;
        
        // Limite Firestore : 500 opérations par batch. On crée un nouveau batch à 490.
        if (operationsCount >= 490) {
          batches.push(writeBatch(this.firestore));
          currentBatchIndex++;
          operationsCount = 0;
        }
        const agendaClone = cloneDeep(agendaEvent);
        agendaClone.uid = 'agev_rec_' + recId;
        docRef = doc(this.firestore, `agenda_events/`, agendaClone.uid!);
        agendaClone.parent_agenda_event_uid = agendaEvent.uid;

        agendaClone.startISO = formatISO(nextCloneDateStart);
        agendaClone.endISO = formatISO(nextCloneDateEnd);

        agendaClone.start_date_day_of_year = getDayOfYear(nextCloneDateStart);
        agendaClone.start_date_year = getYear(nextCloneDateStart);
        agendaClone.end_date_day_of_year = getDayOfYear(nextCloneDateEnd);
        agendaClone.end_date_year = getYear(nextCloneDateEnd);

        const refStart = set(nextCloneDateStart, {
          hours: 0,
          minutes: 0,
          seconds: 0,
          milliseconds: 0,
        });
        const refEnd = set(nextCloneDateEnd, {
          hours: 23,
          minutes: 59,
          seconds: 59,
          milliseconds: 999,
        });

        console.log(refStart, refEnd);
        agendaClone.ref_start_ISO = formatISO(refStart);
        agendaClone.ref_end_ISO = formatISO(refEnd);
        agendaClone.start_date_ts = refStart.getTime();
        agendaClone.end_date_ts = refEnd.getTime();

        // agendaClone.day = getDate(nextCloneDateStart);
        // agendaClone.month = getMonth(nextCloneDateStart);
        // agendaClone.year = getYear(nextCloneDateStart);

        // agendaClone.date_index = [
        //   agendaClone.day.toString() +
        //     '_' +
        //     agendaClone.month.toString() +
        //     '_' +
        //     agendaClone.year.toString(),
        // ];

        // Hydrate agendaEvent
        agendaClone.start_date_formatted = this.utils.formatISODate(
          agendaClone.startISO
        );
        agendaClone.end_date_formatted = this.utils.formatISODate(
          agendaClone.endISO
        );
        agendaClone.start_time_formatted = this.utils.formatTime(
          agendaClone.startISO
        );
        agendaClone.end_time_formatted = this.utils.formatTime(
          agendaClone.endISO
        );
        batches[currentBatchIndex].set(docRef, agendaClone);
        operationsCount++;

        nextCloneDateStart = add(parseISO(agendaClone.startISO), {
          days: addPeriod,
        });
        nextCloneDateEnd = add(parseISO(agendaClone.endISO), {
          days: addPeriod,
        });
        cloneIsBeforeRecEndDate = isBefore(
          nextCloneDateStart,
          chosenEndDate
        );
      }

      // Exécution de tous les batches séquenciellement
      for (const b of batches) {
        await b.commit();
      }
    }
    //NON RECURRENT
    else {
      await setDoc(
        doc(this.firestore, `agenda_events/`, agendaEvent.uid!),
        agendaEvent
      );
    }
  }

  /** Toutes les dates d'une série récurrente, triées (l'événement seul s'il n'est pas récurrent). */
  getEventSeries(agendaEvent: AgendaEvent): AgendaEvent[] {
    const rootUid = agendaEvent.parent_agenda_event_uid || agendaEvent.uid;
    return this.agendaEvents
      .filter(
        (ev) =>
          ev.admin_uid === this.uid &&
          (ev.uid === rootUid || ev.parent_agenda_event_uid === rootUid)
      )
      .sort((a, b) => a.start_date_ts - b.start_date_ts);
  }

  async removeEvents(agendaEvents: AgendaEvent[]) {
    // Limite Firestore : 500 opérations par batch
    for (let i = 0; i < agendaEvents.length; i += 490) {
      const batch = writeBatch(this.firestore);
      agendaEvents
        .slice(i, i + 490)
        .forEach((ev) => batch.delete(doc(this.firestore, `agenda_events/`, ev.uid!)));
      await batch.commit();
    }
  }

  async removeEvent(agendaEvent: AgendaEvent) {
    await deleteDoc(doc(this.firestore, `agenda_events/`, agendaEvent.uid!));
  }

  public getAgendaEvents() {
    return new Promise<AgendaEvent[]>(async (resolve, reject) => {
      // BC-03: collection corrigée — était 'users', doit être 'agenda_events'
      const agendaEventsCollectionRef = collection(this.firestore, 'agenda_events');
      const querySnapshot = await getDocs(agendaEventsCollectionRef);
      querySnapshot.forEach((snap) => {
        const agendaEvt = snap.data() as AgendaEvent;
        if (agendaEvt.status === AgendaEventStatus.ACTIVE) {
          agendaEvt.uid = snap.id;
          this.agendaEvents.push(agendaEvt);
        }
      });
      resolve(this.agendaEvents); // BC-03: retourne this.agendaEvents (était agendaEvents vide)
    });
  }

  public saveDyspos(agendaDyspos: AgendaDyspoItem[]) {
    agendaDyspos.forEach((item) => {
      //console.log(item);
      setDoc(
        doc(
          this.firestore,
          `agenda_dyspos/${this.uid}/dyspo_list/`,
          item.year + '_' + item.month + '_' + item.day
        ),
        item
      );
    });
  }

  public async updateOrCreateDyspo(agendaDyspo: AgendaDyspoItem) {
    const agendaDyspoClone: Partial<AgendaDyspoItem> = { ...agendaDyspo };
    const ref = doc(
      this.firestore,
      `agenda_dyspos/${this.uid}/dyspo_list`,
      agendaDyspo.year + '_' + agendaDyspo.month + '_' + agendaDyspo.day
    );
    await setDoc(ref, agendaDyspoClone);
  }

  public acceptEventInvitation(invitation: AgendaEvent) {
    const foundIndex = invitation.members_invited_uid.findIndex(
      (uid) => uid === this.uid
    );
    if (foundIndex >= 0) {
      invitation.members_invited_uid.splice(foundIndex, 1);
      invitation.members_uid.push(this.uid);
      //Add chatroom info for me
      const userChatroom: Chatroom = {
        count: 0,
        lastMessageRead: '',
        startMessageId: 0,
        nextMessageId: 0,
        isNotifications: true,
      };
      invitation!['user_' + this.uid] = userChatroom;

      // Mise à jour locale immédiate — sans attendre le snapshot Firestore
      const alreadyInEvents = this.agendaEvents.findIndex((e) => e.uid === invitation.uid) >= 0;
      if (!alreadyInEvents) {
        this.agendaEvents.push(invitation);
        this.agendaEventsSubject.next(this.agendaEvents);
      }

      // Les messages envoyés avant l'acceptation comptent comme non lus
      getCountFromServer(
        collection(this.firestore, `agenda_events/${invitation.uid}/messages_list`)
      )
        .then((snap) => {
          userChatroom.count = snap.data().count;
          // Le badge Discussions se recalcule à chaque émission de la liste
          this.agendaEventsSubject.next(this.agendaEvents);
        })
        .catch(() => {})
        .then(() => this.saveOrUpdateEvent(invitation))
        .catch((err) =>
          console.error('acceptEventInvitation save failed:', err)
        );
    } else {
      console.error('Can not find invitation uid in members invited');
    }
  }

  public declineEventInvitation(invitation: AgendaEvent) {
    const foundIndex = invitation.members_invited_uid.findIndex(
      (uid) => uid === this.uid
    );
    if (foundIndex >= 0) {
      invitation.members_invited_uid.splice(foundIndex, 1);
      this.saveOrUpdateEvent(invitation);
    } else {
      console.error('Can not find invitation uid in members invited');
    }
  }

  public async quitEvent(agendaEvent: AgendaEvent, newAdminUid?: string) {
    return new Promise(async (resolve, reject) => {
      // Evt solo
      const isSoloEvent =
        agendaEvent.admin_uid === this.uid &&
        agendaEvent.members_uid.length === 1 &&
        agendaEvent.members_uid[0] === this.uid;

      if (isSoloEvent) {
        console.log('Remove solo event ', agendaEvent);
        this.removeEvent(agendaEvent);
        resolve(true);
      }
      // Evt multi
      else {
        console.log('Quit Event myId => ', this.uid);
        console.log('Event before I quit ', agendaEvent);
        const foundIndex = agendaEvent.members_uid.findIndex(
          (uid) => uid === this.uid
        );
        if (foundIndex >= 0) {
          const updatedAgendaEvent = cloneDeep(agendaEvent);
          // Remove me from chatroom

          const chatroom = agendaEvent!['user_' + this.uid] as Chatroom;
          chatroom.quit_chatroom_at = new Date().getTime();

          //Remove me from list
          updatedAgendaEvent.members_uid.splice(foundIndex, 1);

          // Change admin
          if (newAdminUid) {
            // Check in BD before setting new Admin (He should had left the event)
            const docSnap = await getDoc(
              doc(this.firestore, `agenda_events/`, agendaEvent.uid!)
            );
            if (docSnap.exists()) {
              const eventFetched = docSnap.data() as AgendaEvent;
              if (eventFetched.members_uid.includes(newAdminUid)) {
                updatedAgendaEvent.admin_uid = newAdminUid;
                console.log('Set new admin before quit ', newAdminUid);
              }
              // Error, can not update => Future New admin has quit the event !!
              else {
                reject('Future new admin has left the event');
              }
            } else {
              reject('Can not find agenda event');
            }
          }
          console.log('Quit event ', updatedAgendaEvent);
          await this.saveOrUpdateEvent(updatedAgendaEvent);
          resolve(true);
        } else {
          reject('Can not find uid in agenda event members');
          console.error('Can not find uid in agenda event members');
        }
      }
    });
  }

  async getDyspos(
    uids: string[],
    agendaEvent: AgendaEvent
  ): Promise<FriendDyspo[]> {
    if (!uids || uids.length === 0) return [];
    const dateToCheck = new Date(agendaEvent.startISO);
    const agenda_dyspo_uid =
      getYear(dateToCheck) +
      '_' +
      getMonth(dateToCheck) +
      '_' +
      getDate(dateToCheck);
    
    const fetchPromises = uids.map(async (uid) => {
      const docRef = doc(
        this.firestore,
        `agenda_dyspos/${uid}/dyspo_list`,
        agenda_dyspo_uid
      );
      try {
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const agendaDyspo = docSnap.data() as AgendaDyspoItem;
          return {
            friend_dyspo: agendaDyspo.userDyspo,
            friend_uid: uid,
            dyspo_date_ISO: agendaEvent.startISO,
          } as FriendDyspo;
        }
      } catch (e) {
        // Ignore error and fallback to UNDEFINED
      }
      return {
        friend_dyspo: UserDyspoStatus.UNDEFINED,
        friend_uid: uid,
        dyspo_date_ISO: agendaEvent.startISO,
      } as FriendDyspo;
    });

    const dyspos = await Promise.all(fetchPromises);
    return dyspos;
  }

  /**
   * Événement par uid : d'abord dans les listes déjà chargées (événements +
   * invitations), sinon lu dans Firestore. null si introuvable ou non autorisé.
   */
  async getEventByUid(uid: string): Promise<{ event: AgendaEvent; isInvitation: boolean } | null> {
    const own = this.agendaEvents.find((e) => e.uid === uid);
    if (own) return { event: own, isInvitation: false };
    const invit = this.agendaEventInvitations.find((e) => e.uid === uid);
    if (invit) return { event: invit, isInvitation: true };
    try {
      const snap = await getDoc(doc(this.firestore, 'agenda_events', uid));
      if (!snap.exists()) return null;
      const event = snap.data() as AgendaEvent;
      const isInvitation = !(event.members_uid || []).includes(this.uid);
      return { event, isInvitation };
    } catch (e) {
      this.utils.log('getEventByUid error', e);
      return null;
    }
  }

  /**
   * true si l'utilisateur a déjà au moins une disponibilité renseignée
   * (verte, bleue ou rouge) à partir d'aujourd'hui. Sert à ne pas proposer
   * l'assistant de remplissage à quelqu'un qui a déjà rempli son calendrier.
   * En cas d'erreur, renvoie true pour ne jamais risquer d'écraser ses données.
   */
  async hasFilledDyspos(uid: string): Promise<boolean> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const snap = await getDocs(
        query(
          collection(this.firestore, `agenda_dyspos/${uid}/dyspo_list`),
          where('time', '>=', today.getTime()),
          limit(31)
        )
      );
      // Hors ligne, une réponse vide ne prouve rien
      if (snap.empty && snap.metadata.fromCache) return true;
      return snap.docs.some(
        (d) => (d.data() as AgendaDyspoItem).userDyspo !== UserDyspoStatus.UNDEFINED
      );
    } catch (e) {
      this.utils.log('hasFilledDyspos error', e);
      return true;
    }
  }

  /**
   * Récupère les statuts Dyspo de plusieurs membres sur une période (N jours à
   * partir d'aujourd'hui). Utilisé par le module "All in" pour suggérer les
   * meilleures dates pour un groupe.
   * Retourne : Map<uid, AgendaDyspoItem[]>
   */
  async getGroupDysposForPeriod(
    uids: string[],
    days: number
  ): Promise<Map<string, AgendaDyspoItem[]>> {
    const result = new Map<string, AgendaDyspoItem[]>();
    if (!uids || uids.length === 0) return result;

    const today = new Date();
    const fromTs = today.getTime();
    const toTs = add(today, { days }).getTime();

    await Promise.all(
      uids.map(async (uid) => {
        try {
          const q = query(
            collection(this.firestore, `agenda_dyspos/${uid}/dyspo_list`),
            where('time', '>=', fromTs),
            where('time', '<=', toTs)
          );
          const snap = await getDocs(q);
          result.set(uid, snap.docs.map(d => d.data() as AgendaDyspoItem));
        } catch {
          result.set(uid, []);
        }
      })
    );
    return result;
  }

  /**
   * Charge le statut dyspo d'aujourd'hui pour une liste d'UIDs en une seule
   * vague de requêtes parallèles. Utilisé par la page Amis pour afficher la
   * bulle colorée autour de l'avatar.
   */
  async getTodayDyspos(uids: string[]): Promise<Map<string, UserDyspoStatus>> {
    const result = new Map<string, UserDyspoStatus>();
    if (!uids || uids.length === 0) return result;

    const today = new Date();
    const key = `${getYear(today)}_${getMonth(today)}_${getDate(today)}`;

    await Promise.all(
      uids.map(async (uid) => {
        const docRef = doc(this.firestore, `agenda_dyspos/${uid}/dyspo_list`, key);
        try {
          const snap = await getDoc(docRef);
          result.set(uid, snap.exists()
            ? (snap.data() as AgendaDyspoItem).userDyspo
            : UserDyspoStatus.UNDEFINED
          );
        } catch {
          result.set(uid, UserDyspoStatus.UNDEFINED);
        }
      })
    );

    return result;
  }

  /**
   * Charge le statut dyspo pour une date spécifique pour une liste d'UIDs.
   * Utilisé par la commande vocale pour répondre à "qui est dyspo le...".
   */
  async getDysposForDate(uids: string[], date: Date): Promise<Map<string, UserDyspoStatus>> {
    const result = new Map<string, UserDyspoStatus>();
    if (!uids || uids.length === 0) return result;

    const key = `${getYear(date)}_${getMonth(date)}_${getDate(date)}`;

    await Promise.all(
      uids.map(async (uid) => {
        const docRef = doc(this.firestore, `agenda_dyspos/${uid}/dyspo_list`, key);
        try {
          const snap = await getDoc(docRef);
          result.set(uid, snap.exists()
            ? (snap.data() as AgendaDyspoItem).userDyspo
            : UserDyspoStatus.UNDEFINED
          );
        } catch {
          result.set(uid, UserDyspoStatus.UNDEFINED);
        }
      })
    );

    return result;
  }

  /**
   * Événements d'une personne en conflit avec `agendaEventToCompare` :
   * - agendaEvents : ceux dont les horaires se chevauchent (puce orange)
   * - sameDayEvents : tous ceux du même jour
   */
  async getUserAgendaEvents(
    uid: string,
    agendaEventToCompare: AgendaEvent
  ): Promise<UserAgendaEventsByDay> {
    const agendaEventsCollectionRef = collection(
      this.firestore,
      `agenda_events/`
    );

    // console.log('startDateRef', formatISO(agendaEventToCompare.start_date_ts));
    // console.log('endDateRef', formatISO(agendaEventToCompare.end_date_ts));
    // Requête par le UID courant (règle Firestore) + filtre client-side pour l'ami
    const queryAgendaEvents = query(
      agendaEventsCollectionRef,
      where('members_uid', 'array-contains', this.uid),
      // 31 jours avant : pour voir aussi un événement long commencé plus tôt
      where('start_date_ts', '>=', agendaEventToCompare.start_date_ts - 31 * 24 * 3600 * 1000),
      where('start_date_ts', '<=', agendaEventToCompare.end_date_ts)
    );

    const querySnapshots = await getDocs(queryAgendaEvents);

    const events: AgendaEvent[] = [];
    const sameDayEvents: AgendaEvent[] = [];
    const compareStart = parseISO(agendaEventToCompare.startISO);
    const compareEnd = parseISO(agendaEventToCompare.endISO);
    querySnapshots.forEach((snapshot) => {
      const eventResult = snapshot.data() as AgendaEvent;

      if (eventResult.members_uid?.includes(uid) && eventResult.uid !== agendaEventToCompare.uid) {
        if (
          eventResult.start_date_ts >= agendaEventToCompare.start_date_ts &&
          eventResult.end_date_ts <= agendaEventToCompare.end_date_ts
        ) {
          sameDayEvents.push(eventResult);
        }
        // Deux événements qui se suivent (fin de l'un = début de l'autre) ne se chevauchent pas
        if (
          isBefore(parseISO(eventResult.startISO), compareEnd) &&
          isBefore(compareStart, parseISO(eventResult.endISO))
        ) {
          events.push(eventResult);
        }
      }
    });

    const result: UserAgendaEventsByDay = {
      uid,
      agendaEvents: events,
      sameDayEvents,
      // day: agendaEventToCompare.day,
      // month: agendaEventToCompare.month,
      // year: agendaEventToCompare.year,
    };

    return result;
  }

  async getUserAgendaEventsAndDyspos(
    uid: string,
    checkUserShare: boolean
  ): Promise<{
    agendaEvents: AgendaEvent[];
    dyspos: AgendaDyspoItem[];
    allowShare: boolean;
  }> {
    let allowShare = true;
    if (checkUserShare) {
      const docRef = doc(this.firestore, `users`, uid);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const result = docSnap.data() as AppUser;
        // ?? true : si le champ est absent (anciens comptes), on partage par défaut
        allowShare = result.appSettings?.shareAgenda ?? true;
        if (!allowShare) {
          return {
            agendaEvents: [],
            dyspos: [],
            allowShare: false,
          };
        }
      }
    }
    const agendaEventsCollectionRef = collection(
      this.firestore,
      `agenda_events/`
    );

    // Requête par le UID courant (règle Firestore) + filtre client-side pour l'ami (uid)
    const queryAgendaEvents = query(
      agendaEventsCollectionRef,
      where('members_uid', 'array-contains', this.uid)
    );

    const agendaDysposCollectionRef = collection(
      this.firestore,
      `agenda_dyspos/${uid}/dyspo_list`
    );

    const querySnapshotsEvents = await getDocs(queryAgendaEvents);
    let querySnapshotsDyspos;
    try {
      querySnapshotsDyspos = await getDocs(agendaDysposCollectionRef);
    } catch (err: any) {
      // Règles Firestore : dyspos réservées aux amis acceptés, si le partage est actif
      if (err?.code !== 'permission-denied') throw err;
      return { agendaEvents: [], dyspos: [], allowShare: false };
    }

    const events: AgendaEvent[] = [];
    const dyspos: AgendaDyspoItem[] = [];

    querySnapshotsEvents.forEach((snapshot) => {
      const evt = snapshot.data() as AgendaEvent;
      if (evt.members_uid?.includes(uid)) {
        events.push(evt);
      }
    });

    querySnapshotsDyspos.forEach((snapshot) => {
      dyspos.push(snapshot.data() as AgendaDyspoItem);
    });

    return {
      agendaEvents: events,
      dyspos,
      allowShare,
    };
  }

  /**
   * Returns the 14-day custody pattern re-ordered so that week 1 is the current week.
   * The stored pattern is relative to `refMondayMs` (cycle start). After an odd number
   * of weeks, the stored week 1 is actually next week, so the two halves are swapped.
   * Saving this pattern with applyCustodySchedule() (which restarts the cycle this
   * Monday) keeps the calendar unchanged.
   */
  custodyPatternForCurrentWeek(schedule: boolean[], refMondayMs?: number): boolean[] {
    const pattern = [...schedule];
    if (pattern.length !== 14 || !refMondayMs) return pattern;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const jsDay = today.getDay();
    const thisMonday = new Date(today);
    thisMonday.setDate(today.getDate() + (jsDay === 0 ? -6 : 1 - jsDay));

    const weeks = Math.round((thisMonday.getTime() - refMondayMs) / (7 * 86400000));
    const isOdd = ((weeks % 2) + 2) % 2 === 1;
    return isOdd ? [...pattern.slice(7), ...pattern.slice(0, 7)] : pattern;
  }

  /**
   * Pre-fills the user's dyspo calendar for 12 months.
   *
   * options.refMondayMs  — timestamp of the original reference Monday (for renewals,
   *                        so the 14-day cycle stays continuous). Omit for initial fill.
   * options.startFromMs  — timestamp to start filling from (for renewals = previous
   *                        end date). Omit for initial fill (starts from this Monday).
   */
  async applyCustodySchedule(
    uid: string,
    custodyDays: boolean[],
    options?: { refMondayMs: number; startFromMs: number }
  ): Promise<void> {
    let refMonday: Date;
    let startDate: Date;

    if (options) {
      refMonday = new Date(options.refMondayMs);
      startDate = new Date(options.startFromMs);
      startDate.setHours(0, 0, 0, 0);
    } else {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const jsDay = today.getDay();
      const daysToMonday = jsDay === 0 ? -6 : 1 - jsDay;
      refMonday = new Date(today);
      refMonday.setDate(today.getDate() + daysToMonday);
      startDate = new Date(refMonday);
    }

    const endDate = addMonths(startDate, 12);

    // Firestore batch limit = 500 ops. 12 months ≈ 365 days — safe in one batch.
    const batch = writeBatch(this.firestore);
    const currentDate = new Date(startDate);

    while (currentDate < endDate) {
      const daysDiff = Math.round(
        (currentDate.getTime() - refMonday.getTime()) / 86400000
      );
      const cycleIndex = ((daysDiff % 14) + 14) % 14;
      const y = getYear(currentDate);
      const m = getMonth(currentDate);
      const d = getDate(currentDate);

      // Custody day → DYSPOWITHKIDS (blue), free day → DYSPO (green)
      const status = custodyDays[cycleIndex]
        ? UserDyspoStatus.DYSPOWITHKIDS
        : UserDyspoStatus.DYSPO;

      const ref = doc(
        this.firestore,
        `agenda_dyspos/${uid}/dyspo_list`,
        `${y}_${m}_${d}`
      );
      batch.set(ref, {
        time: currentDate.getTime(),
        userDyspo: status,
        day: d,
        month: m,
        year: y,
      } as AgendaDyspoItem);

      currentDate.setDate(currentDate.getDate() + 1);
    }

    await batch.commit();

    // Persist fill metadata so the renewal check can detect expiry.
    await updateDoc(doc(this.firestore, 'users', uid), {
      dyspo_ref_monday_ms: refMonday.getTime(),
      dyspo_fill_end_date_ms: endDate.getTime(),
      custody_schedule: custodyDays,
    });
  }

  unsubscribeAllAfterLogoutEvent() {
    if (this.dysposOnSpnashotCancel) this.dysposOnSpnashotCancel();
    if (this.eventsOnSnapshotCancel) this.eventsOnSnapshotCancel();
    if (this.holidaysOnSnapshotCancel) this.holidaysOnSnapshotCancel();
    if (this.eventInvitationsOnSnapshotCancel) this.eventInvitationsOnSnapshotCancel();
    this.agendaEvents = [];
    this.agendaDyspos = [];
    this.holidays = [];
    this.agendaEventInvitations = [];
    this.agendaEventInvitationsSubject.next(this.agendaEventInvitations);
    this.agendaEventsSubject.next(this.agendaEvents);
    this.agendaDysposSubject.next({
      action: 'REMOVED',
      items: this.agendaDyspos,
    });
    this.holidaysSubject.next({
      action: 'REMOVED',
      items: this.holidays,
    });
  }
}
