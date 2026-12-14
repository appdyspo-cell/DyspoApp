import { Injectable } from '@angular/core';
import {
  Firestore,
  collection,
  collectionData,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import {
  AppDeviceContact,
  AppUser,
  Friend,
  FriendGroup,
  FriendStatus,
  UserStatus,
} from '../models/models';
import { UtilsService } from './utils.service';
import { NotificationService } from './notification.service';
import { UserService } from './user.service';
import { BehaviorSubject, Observable } from 'rxjs';
import { LoggerService } from './logger.service';
import { ContactPayload, Contacts } from '@capacitor-community/contacts';
import { environment } from 'src/environments/environment';
import { App } from '@capacitor/app';
import { isEqual } from 'lodash';

@Injectable({
  providedIn: 'root',
})
export class FriendsService {
  public friends: Friend[] = [];
  public friendGroups: FriendGroup[] = [];
  //public friendsSuggested: Friend[] = [];
  public friendsSubject = new BehaviorSubject<Friend[]>([]);
  public friendGroupsSubject = new BehaviorSubject<FriendGroup[]>([]);

  public friends$!: Observable<Friend[]>;
  public friendGroups$!: Observable<FriendGroup[]>;

  /** Onglet à ouvrir au prochain ionViewWillEnter de FriendsPage (consommé une seule fois). */
  pendingOpenSegment: string | null = null;
  onSnapshotFriendGroupsCancel!: import('@angular/fire/firestore').Unsubscribe;
  onSnapshotFriendsCancel!: import('@angular/fire/firestore').Unsubscribe;

  //Contacts
  public contacts: ContactPayload[] = [];
  public appContacts: AppDeviceContact[] = [];
  public appContactsGrouped: {
    letter: string;
    contacts: AppDeviceContact[];
  }[] = [];
  /** Dedup : si initContacts() est déjà en cours, les appelants concurrents
   *  attendent la même promesse plutôt que de lancer un second chargement. */
  private _initContactsPromise: Promise<void> | null = null;

  constructor(
    private firestore: Firestore,
    private utils: UtilsService,
    private userSvc: UserService,
    private logger: LoggerService,
    private notificationSvc: NotificationService
  ) {
    this.friends$ = this.friendsSubject.asObservable();
    this.friendGroups$ = this.friendGroupsSubject.asObservable();

    App.addListener('resume', () => {
      if (this.userSvc.userInfo?.uid) {
        this.unsubscribeAllAfterLogoutEvent();
        this.initService(this.userSvc.userInfo?.uid);
        this.initContacts();
      }
    });
  }

  async unblockFriend(friend: Friend) {
    return new Promise(async (resolve, reject) => {
      // Update my list of friends
      const uid = this.userSvc.userInfo?.uid;
      const docRef = doc(
        this.firestore,
        `friends/${uid}/friend_list/${friend.friend_uid}`
      );
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        updateDoc(docSnap.ref, {
          friend_status: FriendStatus.FRIEND,
          since: new Date().getTime(),
        }).then(() => {
          console.log('Finished update my friend list');
        });
      }

      // Update his list of friends
      const collectionFriendRef = collection(
        this.firestore,
        `friends/${friend.userData?.uid}/friend_list`
      );
      const queryFriend = query(
        collectionFriendRef,
        where('friend_uid', '==', uid)
      );
      const docFriendSnap = await getDocs(queryFriend);
      if (!docFriendSnap.empty) {
        const target = docFriendSnap.docs[0];

        updateDoc(target.ref, {
          friend_status: FriendStatus.FRIEND,
          since: new Date().getTime(),
        }).then(() => {
          console.log('Finished update his friend list');
          resolve('OK');
        });
      }
    });
  }

  getFriendAndPush(friend: Friend) {
    return new Promise(async (resolve, reject) => {
      if (!friend.friend_uid) {
        reject('NO_UID');
      }
      const docRef = doc(this.firestore, `users`, friend.friend_uid!);
      const list = this.friends;
      this.pendingFriends.set(friend.friend_uid!, friend);
      // D'abord la copie du téléphone (immédiate), sinon le serveur
      const cachedSnap = await getDocFromCache(docRef).catch(() => undefined);
      const docSnap = cachedSnap?.exists()
        ? cachedSnap
        : await getDoc(docRef).catch(() => undefined);

      // Retiré de la liste pendant la lecture, ou liste rechargée entre-temps
      if (this.pendingFriends.get(friend.friend_uid!) !== friend) {
        reject('FRIEND_REMOVED');
        return;
      }
      this.pendingFriends.delete(friend.friend_uid!);

      if (docSnap?.exists()) {
        // console.log('Document data:', docSnap.data());
        const userData = docSnap.data() as AppUser;
        friend.userData = userData;
        friend.userData.uid = docSnap.id;
        this.friends.push(friend);
        resolve(friend);
        if (docSnap === cachedSnap) this.refreshFriend(friend.friend_uid!, list);
      } else {
        // docSnap.data() will be undefined in this case !
        console.log('No such document!');
        reject('USER_NOT_FOUND');
      }
    });
  }

  /** Amis en cours de lecture : leurs changements arrivés entre-temps ne doivent pas être perdus */
  private pendingFriends = new Map<string, Friend>();

  /** Ami affiché depuis la copie du téléphone : met à jour sa photo et son nom s'ils ont changé */
  private async refreshFriend(friendUid: string, list: Friend[]) {
    const snap = await getDoc(doc(this.firestore, `users`, friendUid)).catch(() => undefined);
    if (!snap?.exists() || list !== this.friends) return;
    const friend = list.find((elt) => elt.friend_uid === friendUid);
    if (!friend) return;
    const userData = { ...(snap.data() as AppUser), uid: snap.id };
    if (isEqual(friend.userData, userData)) return;
    friend.userData = userData;
    this.friendsSubject.next(this.friends);
  }

  initService(uid: string) {
    console.log('Init Friend Service...');
    const that = this;
    this.friends = [];
    this.friendGroups = [];
    this.pendingFriends.clear();
    const friendsCollectionRef = collection(
      this.firestore,
      `friends/${uid}/friend_list`
    );
    const friendGroupsCollectionRef = collection(
      this.firestore,
      `friend_groups/${uid}/friend_group_list`
    );
    // Pas pour ici, mais pour les discussion par ex
    //const queryFriendGroups = query(friendGroupsCollectionRef, where("members_uid", "array-contains", uid));

    this.onSnapshotFriendsCancel = onSnapshot(
      friendsCollectionRef,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'modified') {
            const friendModified = change.doc.data() as Friend;
            friendModified.friend_uid = change.doc.id; // manquait : sans ça, findIndex retourne toujours -1

            const foundIndex = this.friends.findIndex(
              (elt) => elt.friend_uid === friendModified.friend_uid
            );
            if (foundIndex >= 0) {
              const userData = this.friends[foundIndex].userData;
              friendModified.userData = userData;
              this.friends[foundIndex] = friendModified;
              this.friendsSubject.next(this.friends);
            } else {
              const pending = this.pendingFriends.get(friendModified.friend_uid);
              if (pending) Object.assign(pending, friendModified);
            }
          }
          if (change.type === 'added') {
            const friendAdded = change.doc.data() as Friend;
            friendAdded.friend_uid = change.doc.id;
            const foundIndex = this.friends.findIndex(
              (elt) => elt.friend_uid === friendAdded.friend_uid
            );
            if (foundIndex >= 0) {
              //Do nothing
            } else {
              const friend = change.doc.data() as Friend;
              friend.friend_uid = change.doc.id;

              this.getFriendAndPush(friend)
                .then((resPromise) => {
                  that.friendsSubject.next(that.friends);
                })
                .catch((err) => {
                  console.log(err);
                });
            }
          }
          if (change.type === 'removed') {
            const friendRemoved = change.doc.data() as Friend;
            friendRemoved.friend_uid = change.doc.id;
            this.pendingFriends.delete(friendRemoved.friend_uid);
            const foundIndex = this.friends.findIndex(
              (elt) => elt.friend_uid === friendRemoved.friend_uid
            );
            if (foundIndex >= 0) {
              this.friends.splice(foundIndex, 1);
            }
            this.friendsSubject.next(this.friends);
          }
        });
      }
    );

    // Friend Groups
    this.onSnapshotFriendGroupsCancel = onSnapshot(
      friendGroupsCollectionRef,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          const friendGroupFetched = change.doc.data() as FriendGroup;
          let foundIndex = this.friendGroups.findIndex((elt) => {
            return elt.uid === friendGroupFetched.uid;
          });
          if (change.type === 'modified' && foundIndex > -1) {
            this.friendGroups[foundIndex] = friendGroupFetched;
            this.friendGroupsSubject.next(this.friendGroups);
          }
          if (change.type === 'added' && foundIndex < 0) {
            this.friendGroups.push(friendGroupFetched);
            this.friendGroupsSubject.next(this.friendGroups);
          }
          if (change.type === 'removed') {
            const foundIndex = this.friendGroups.findIndex(
              (elt) => elt.uid === friendGroupFetched.uid
            );
            if (foundIndex >= 0) {
              this.friendGroups.splice(foundIndex, 1);
            }
            this.friendGroupsSubject.next(this.friendGroups);
          }
        });
      }
    );
  }

  isMyFriend(uid: string): boolean {
    const my_uid = this.userSvc.userInfo?.uid || 'unknown';
    const myFriendsUids = this.friends.map((friend) => friend.friend_uid);
    if (my_uid !== uid) {
      return myFriendsUids.includes(uid);
    } else {
      return true;
    }
  }

  /** Calcule le nombre d'amis en commun avec un autre utilisateur.
   *  Charge la friendlist de l'autre user depuis Firestore (uniquement les FRIEND)
   *  puis compare avec nos propres amis. */
  async getCommonFriendsCount(otherUserUid: string): Promise<number> {
    try {
      const myFriendUids = new Set(
        this.friends
          .filter((f) => f.friend_status === FriendStatus.FRIEND)
          .map((f) => f.friend_uid)
          .filter(Boolean) as string[]
      );

      if (myFriendUids.size === 0) return 0;

      const otherFriendListRef = collection(
        this.firestore,
        `friends/${otherUserUid}/friend_list`
      );
      const otherFriendsSnap = await getDocs(
        query(otherFriendListRef, where('friend_status', '==', FriendStatus.FRIEND))
      );

      let count = 0;
      otherFriendsSnap.forEach((snap) => {
        const data = snap.data() as Friend;
        if (data.friend_uid && myFriendUids.has(data.friend_uid)) {
          count++;
        }
      });
      return count;
    } catch {
      return 0;
    }
  }

  getFriendStatus(uid: string): FriendStatus {
    const foundIndex = this.friends.findIndex((f) => {
      return f.friend_uid === uid;
    });
    if (foundIndex > -1) {
      return this.friends[foundIndex].friend_status!;
    } else {
      return FriendStatus.NOFRIEND;
    }
  }

  async getUserStatus(uid: string): Promise<UserStatus | undefined> {
    const docRef = doc(this.firestore, `users`, uid);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const user = docSnap.data() as AppUser;
      return user.status;
    }
    return undefined;
  }

  async invite(membre: AppUser, showToast = false): Promise<boolean> {
    try {
      const uid = this.userSvc.userInfo?.uid || 'unknown';
      //Check if membre has been blocked or deleted

      const userSatus = await this.getUserStatus(membre.uid);
      if (userSatus === UserStatus.DELETED) {
        this.utils.showToastError('Ce compte a été supprimé');
        return false;
      }
      if (userSatus === UserStatus.BANNED) {
        this.utils.showToastError('Ce compte a été suspendu');
        return false;
      }
      if (!userSatus) {
        this.utils.showToastError("Ce compte n'existe pas");
        return false;
      }
      const myInviteData = {
        friend_uid: membre.uid,
        friendLastname: membre.lastname,
        friendFirstname: membre.firstname,
        friend_status: FriendStatus.INVITED,
        requestDate: new Date().getTime(),
      };
      await setDoc(
        doc(this.firestore, `friends/${uid}/friend_list`, membre.uid),
        myInviteData,
        { merge: true }
      );

      const hisSuggestionData = {
        friend_uid: uid,
        friendLastname: this.userSvc.userInfo?.lastname,
        friendFirstname: this.userSvc.userInfo?.firstname,
        friend_status: FriendStatus.SUGGESTED,
        requestDate: new Date().getTime(),
      };
      await setDoc(
        doc(this.firestore, `friends/${membre.uid}/friend_list`, uid),
        hisSuggestionData,
        { merge: true }
      );

      //this.utils.hideLoader();
      if (showToast) this.utils.showToastSuccess('Invitation envoyée');
      this.notificationSvc.sendInviteFriendNotif(membre.uid);
      return true;
    } catch (err: any) {
      //this.utils.hideLoader();
      this.utils.showToastError('Erreur');
      return false;
    }
  }

  async inviteFromDeviceContact(contact: AppDeviceContact, showToast = false) {
    try {
      const uid = this.userSvc.userInfo?.uid || 'unknown';
      console.log(contact);
      //Check if membre has been blocked
      //this.friendService
      //this.utils.showLoader();

      const myInviteData = {
        friend_uid: contact.uid,
        friendLastname: contact.display,
        friendFirstname: contact.initials,
        friend_status: FriendStatus.INVITED,
        requestDate: new Date().getTime(),
      };
      await setDoc(
        doc(this.firestore, `friends/${uid}/friend_list`, contact.uid!),
        myInviteData,
        { merge: true }
      );

      const hisSuggestionData = {
        friend_uid: uid,
        friendLastname: this.userSvc.userInfo?.lastname,
        friendFirstname: this.userSvc.userInfo?.firstname,
        friend_status: FriendStatus.SUGGESTED,
        requestDate: new Date().getTime(),
      };
      await setDoc(
        doc(this.firestore, `friends/${contact.uid}/friend_list`, uid),
        hisSuggestionData,
        { merge: true }
      );

      //this.utils.hideLoader();
      if (showToast) this.utils.showToastSuccess('Invitation envoyée');
      this.notificationSvc.sendInviteFriendNotif(contact.uid!);
      return true;
    } catch (err: any) {
      //this.utils.hideLoader();
      this.utils.showToastError('Erreur');
      return false;
    }
  }

  async addFriend(friend: Friend) {
    console.log('Add friend');
    const uid = this.userSvc.userInfo?.uid || 'unknown';
    const since = new Date().getTime();

    await Promise.all([
      updateDoc(
        doc(this.firestore, `friends/${uid}/friend_list/${friend.friend_uid}`),
        { friend_status: FriendStatus.FRIEND, since }
      ),
      updateDoc(
        doc(this.firestore, `friends/${friend.friend_uid}/friend_list/${uid}`),
        { friend_status: FriendStatus.FRIEND, since }
      ),
    ]);
  }

  async saveFriendGroup(friendGroup: FriendGroup) {
    const uid = this.userSvc.userInfo?.uid || 'unknown';
    // Check each member is my friend
    const members: string[] = [];
    friendGroup.members_uid.forEach((member) => {
      if (this.isMyFriend(member)) {
        members.push(member);
      } else {
        this.utils.showToastError("Une erreur s'est produite");
        this.logger.sendLog(
          member +
            ' is not a friend of mine. Can not attach to group ' +
            friendGroup.label,
          'saveFriendGroup',
          this.userSvc.userInfo?.uid || 'unknown'
        );
      }
    });

    if (members.length === 0) {
      this.utils.showToastError(
        "Une erreur s'est produite. Votre liste ne peut pas être vide"
      );
    } else {
      friendGroup.members_uid = members;
      await setDoc(
        doc(
          this.firestore,
          `friend_groups/${uid}/friend_group_list`,
          friendGroup.uid!
        ),
        friendGroup
      );
    }
  }

  async updateFriendGroup(friendGroup: FriendGroup) {
    const uid = this.userSvc.userInfo?.uid || 'unknown';
    const friendGroupClone: Partial<FriendGroup> = { ...friendGroup };
    //delete appUserClone.id;
    const ref = doc(
      this.firestore,
      `friend_groups/${uid}/friend_group_list/${friendGroupClone.uid}`
    );
    return updateDoc(ref, friendGroupClone);
  }

  async deleteFriend(friend: Friend, listElement: any) {
    console.log('delete friend');
    const uid = this.userSvc.userInfo?.uid;
    const batch = writeBatch(this.firestore);
    // Remove invitation in my collection
    batch.delete(
      doc(this.firestore, `friends/${uid}/friend_list/${friend.friend_uid}`)
    );
    // Remove invitation in his collection
    batch.delete(
      doc(this.firestore, `friends/${friend.friend_uid}/friend_list/${uid}`)
    );

    // Suppression du lien ami — opération principale (critique).
    await batch.commit();

    // Nettoyage de nos propres groupes qui contenaient cet ami — secondaire.
    // Enveloppé dans try/catch : une erreur ici (index manquant, réseau…)
    // ne doit jamais faire échouer la suppression qui, elle, a déjà réussi.
    try {
      if (!friend.friend_uid) return;
      const mygroups_snapshots = await getDocs(
        query(
          collection(this.firestore, `friend_groups/${uid}/friend_group_list`),
          where('members_uid', 'array-contains', friend.friend_uid)
        )
      );

      if (!mygroups_snapshots.empty) {
        const groupBatch = writeBatch(this.firestore);
        mygroups_snapshots.forEach((snap) => {
          const group = snap.data() as FriendGroup;
          const updated = group.members_uid.filter((m) => m !== friend.friend_uid);
          groupBatch.update(snap.ref, { members_uid: updated });
        });
        await groupBatch.commit();
      }
    } catch (err) {
      console.warn('[FriendsService] nettoyage des groupes après deleteFriend échoué (non-critique) :', err);
    }
  }

  async deleteFriendGroup(friendGroup: FriendGroup, listElement: any) {
    const uid = this.userSvc.userInfo?.uid;
    await deleteDoc(
      doc(
        this.firestore,
        `friend_groups/${uid}/friend_group_list/${friendGroup.uid}`
      )
    );
  }

  unsubscribeAllAfterLogoutEvent() {
    try {
      this.onSnapshotFriendsCancel();
      this.onSnapshotFriendGroupsCancel();
      this.friends = [];
      this.friendGroups = [];
      this.friendGroupsSubject.next(this.friendGroups);
      this.friendsSubject.next(this.friends);
      this.appContactsGrouped = [];
      this.contacts = [];
      this.appContacts = [];
      this._initContactsPromise = null;
    } catch (err) {
      //console.log('Can not unsubscribe ', err);
    }
  }

  groupContactsByAlphabet(contacts: AppDeviceContact[]) {
    const groups: Record<string, AppDeviceContact[]> = {};
    contacts.forEach((contact) => {
      const letter = contact.display.charAt(0).toUpperCase();
      groups[letter] = groups[letter] || [];
      groups[letter].push(contact);
    });
    return Object.keys(groups)
      .sort()
      .map((letter) => ({
        letter,
        contacts: groups[letter].sort(
          (a: AppDeviceContact, b: AppDeviceContact) =>
            a.display.localeCompare(b.display)
        ),
      }));
  }

  async initContacts(): Promise<void> {
    // Dedup : si un chargement est déjà en cours, retourner la même promesse.
    if (this._initContactsPromise) {
      return this._initContactsPromise;
    }
    // Réinitialiser avant chaque nouveau chargement pour éviter les doublons.
    this.appContacts = [];
    this.appContactsGrouped = [];
    const p = this._execInitContacts();
    this._initContactsPromise = p;
    p.finally(() => { this._initContactsPromise = null; });
    return p;
  }

  private async _execInitContacts(): Promise<void> {
    try {
    const perm = await Contacts.requestPermissions();
    if (perm.contacts !== 'granted') {
      console.warn('[FriendsService] Contacts permission denied');
      return;
    }
    const result = await Contacts.getContacts({
      projection: {
        name: true,
        phones: true,
      },
    });
    console.log(`[FriendsService] getContacts: ${result.contacts.length} contacts bruts`);

    // const res = (await this.userSvc.getMartinContacts()) as any;
    // const martinContacts = [];

    // for (let contact of res.data.contacts) {
    //   contact = JSON.parse(contact);
    //   martinContacts.push(contact);
    // }

    // console.log(martinContacts);

    for (const contact of result.contacts) {
      //for (const contact of this.dbContacts) {
      try {
        if (!contact.name?.display?.startsWith('.')) {
          let canAdd = false;
          let appContact: AppDeviceContact = {
            uid: undefined,
            phone_number: '',
            is_member: undefined,
            is_my_friend: undefined,
            display: 'unknown',
            initials: '',
            avatar: undefined,
            contactId: contact.contactId,
          };

          if (contact.name?.display) {
            if (contact.name.display.length === 0) {
              canAdd = false;
            } else if (contact.name.display.length === 1) {
              canAdd = true;
              appContact.display = contact.name?.display;
              appContact.initials = contact.name.display.toUpperCase();
            } else if (contact.name.display.length > 1) {
              canAdd = true;
              appContact.display = contact.name.display;
              appContact.initials =
                contact.name?.display[0]?.toUpperCase() +
                contact.name?.display[1]?.toUpperCase();
            }
          } else {
            canAdd = false;
          }

          let number = contact.phones?.[0]?.number;
          if (number && canAdd) {
            //Initials
            if (
              contact.name?.family &&
              contact.name.given &&
              contact.name.given.length > 0 &&
              contact.name.family.length > 0
            ) {
              appContact.initials =
                contact.name?.given[0].toUpperCase() +
                contact.name?.family[0].toUpperCase();
            }

            let chiffresTrouves = number.match(/[0-9]/g);
            if (chiffresTrouves) {
              number = chiffresTrouves.join('');
              if (number.trim().length >= 9) {
                number = number.trim().slice(-9);
                appContact.phone_number = number;

                this.appContacts.push(appContact);
              }
            }
          }
        }
      } catch (err: any) {
        console.error(err);
        this.logger.sendError(
          err,
          'fetchContactsData',
          this.userSvc.userInfo?.uid!
        );
      }
    }
    console.log(`[FriendsService] Contacts valides après filtre: ${this.appContacts.length}`);
    this.appContactsGrouped = this.groupContactsByAlphabet(this.appContacts);
    console.log(`[FriendsService] Groupes: ${this.appContactsGrouped.length}`);

    //Send debug data
    if (environment.sendDebugData) {
      const debug_data = [];
      for (const contact of result.contacts) {
        debug_data.push(JSON.stringify(contact));
      }
      this.logger.sendDebugData({
        msg: 'Contacts for ' + this.userSvc.userInfo?.uid,
        data: {
          contacts: JSON.stringify(result.contacts),
          contactsGrouped: JSON.stringify(this.appContactsGrouped),
        },
        //dataString: JSON.stringify(debug_data),
        user_id: this.userSvc.userInfo?.uid,
      });
    }
    } catch (err: any) {
      // Ne jamais rejeter la promesse — on log et on laisse la page afficher
      // la liste vide plutôt que de planter le flux entier.
      console.error('[FriendsService] _execInitContacts error:', err);
      this.logger.sendError(err, '_execInitContacts', this.userSvc.userInfo?.uid!);
    }
  }
}
