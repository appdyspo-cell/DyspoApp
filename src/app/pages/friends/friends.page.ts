import {
  Component,
  ElementRef,
  OnInit,
  QueryList,
  ViewChildren,
} from '@angular/core';
import { NavigationExtras, Router } from '@angular/router';
import { Preferences } from '@capacitor/preferences';
import {
  AlertController,
  AnimationController,
  IonItemGroup,
  ModalController,
  NavController,
  Platform,
} from '@ionic/angular';
import { Observable, Subscription } from 'rxjs';
import { HelperComponent } from 'src/app/components/helper/helper.component';
import { FriendProfileComponent } from 'src/app/components/friend-profile/friend-profile.component';
import {
  AppDeviceContact,
  AppUser,
  Friend,
  FriendGroup,
  FriendStatus,
  ShowHelper,
  UserDyspoStatus,
} from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { FriendsService } from 'src/app/services/friends.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';

@Component({
    selector: 'app-friends',
    templateUrl: './friends.page.html',
    styleUrls: ['./friends.page.scss'],
    standalone: false
})
export class FriendsPage implements OnInit {
  @ViewChildren(IonItemGroup, { read: ElementRef }) itemGroups!: QueryList<any>;
  scroll = false;
  showHelper = false;
  async showProfile(friend: Friend, $event: MouseEvent) {
    $event.stopPropagation();
    const modal = await this.modalCtrl.create({
      component: FriendProfileComponent,
      componentProps: { user: friend.userData, isFriend: true },
      cssClass: 'friend-profile-modal',
    });
    await modal.present();
    const { data } = await modal.onWillDismiss();
    if (data === 'removed') {
      this.utils.showToastSuccess(`${friend.userData?.firstname} retiré de vos amis`);
    }
  }

  async openFriendProfile(user: AppUser) {
    // isFriend vaut false par défaut dans FriendProfileComponent : il faut le
    // calculer, sinon un ami est affiché comme un inconnu (pas d'« Amis en
    // commun », bouton « Demander en ami »). Sert aussi aux résultats de recherche.
    const isFriend = this.friends.some((f) => (f.friend_uid || f.uid) === user.uid);
    const modal = await this.modalCtrl.create({
      component: FriendProfileComponent,
      componentProps: { user, isFriend },
      cssClass: 'friend-profile-modal',
    });
    await modal.present();
  }

  /** Ouvre la fiche d'un ami qui nous a envoyé une invitation, avec Accepter / Refuser */
  async openInvitationProfile(friend: Friend, $event: MouseEvent) {
    $event.stopPropagation();
    const modal = await this.modalCtrl.create({
      component: FriendProfileComponent,
      componentProps: {
        user: friend.userData,
        isFriend: false,
        isPendingInvitation: true,
      },
      cssClass: 'friend-profile-modal',
    });
    await modal.present();
    const { data } = await modal.onWillDismiss();
    if (data === 'accepted') {
      this.utils.showToastSuccess(`${friend.userData?.firstname} ajouté à vos amis !`);
    } else if (data === 'declined') {
      this.utils.showToast(`Invitation de ${friend.userData?.firstname} refusée`);
    }
  }

  scrollToLetter(letter: string) {
    for (let i = 0; i < this.friendsAlpha.length; i++) {
      const group = this.friendsAlpha[i];
      if (group.letter == letter) {
        const group = this.itemGroups.filter((element, index) => index === i);
        if (group) {
          const el: any = group[0];
          el.nativeElement.scrollIntoView();
        }
        return;
      }
    }
  }

  openContacts() {
    //this.navCtrl.navigateForward('device-contacts');
    this.navCtrl.navigateForward('fix-contacts');
  }

  defaultImage = 'assets/logo.svg';
  selectSegment = 'friends';
  rate = 3;
  uid: any;

  friends$: Observable<Friend[]>;
  friendGroups$: Observable<FriendGroup[]>;

  friends: Friend[] = [];
  friendsAlpha: { letter: string; contacts: Friend[] }[] = [];
  friendGroups: FriendGroup[] = [];
  friendsSuggested: Friend[] = [];
  /** Demandes d'ami que j'ai envoyées, en attente de réponse */
  friendsSent: Friend[] = [];

  inputSearch = '';
  autocompleteItems: AppUser[] = [];
  allOtherUsers: AppUser[] = [];
  friendsSubscrition: Subscription;
  friendGroupsSubscrition: Subscription;

  /** Statut dyspo d'aujourd'hui par friend_uid — alimente la bulle de l'avatar */
  friendTodayDyspoMap = new Map<string, UserDyspoStatus>();
  UserDyspoStatus = UserDyspoStatus;

  /**
   * Cache des bulles dyspo : évite N requêtes Firestore à chaque retour sur l'onglet.
   * Invalidé si le jour change ou si la liste d'amis change.
   */
  private _dyspoCache: { date: string; key: string; map: Map<string, UserDyspoStatus> } | null = null;

  // Lignes identifiées par uid : quand Firestore renvoie de nouveaux objets,
  // Angular réutilise les lignes existantes au lieu de recréer les <img>
  // (sinon chaque photo se recharge et clignote).
  trackByFriendUid = (_: number, f: Friend) => f.friend_uid || f.uid;
  trackByUid = (_: number, u: { uid?: string }) => u.uid;

  /** Photo introuvable ou illisible → avatar par défaut (une seule fois) */
  onAvatarError(event: Event) {
    const img = event.target as HTMLImageElement;
    if (!img.src.endsWith(this.defaultImage)) img.src = this.defaultImage;
  }

  get filteredFriends(): Friend[] {
    if (!this.inputSearch) return this.friends;
    const query = this.inputSearch.toUpperCase();
    return this.friends.filter(
      (f) =>
        (f.userData?.firstname ?? '').toUpperCase().includes(query) ||
        (f.userData?.lastname ?? '').toUpperCase().includes(query)
    );
  }

  constructor(
    public utils: UtilsService,
    public alertCtrl: AlertController,
    public route: Router,
    private userSvc: UserService,
    public friendService: FriendsService,
    public animationCtrl: AnimationController,
    private navCtrl: NavController,
    private modalCtrl: ModalController,
    private platform: Platform,
    private agendaSvc: AgendaService
  ) {
    this.friends$ = this.friendService.friends$;
    this.friendGroups$ = this.friendService.friendGroups$;

    this.friendsSubscrition = this.friends$.subscribe((friends) => {
      this.friends = friends
        .filter((elt) => elt.friend_status === FriendStatus.FRIEND)
        .sort((a, b) =>
          (a.userData?.firstname ?? '').localeCompare(b.userData?.firstname ?? '', 'fr', { sensitivity: 'base' })
        );
      this.friendsAlpha = this.groupContactsByAlphabet(this.friends);

      this.friendsSuggested = friends
        .filter((elt) => elt.friend_status === FriendStatus.SUGGESTED)
        .sort((a, b) =>
          (a.userData?.firstname ?? '').localeCompare(b.userData?.firstname ?? '', 'fr', { sensitivity: 'base' })
        );

      this.friendsSent = friends
        .filter((elt) => elt.friend_status === FriendStatus.INVITED)
        .sort((a, b) => (b.requestDate || 0) - (a.requestDate || 0));

      // Calcul asynchrone des amis communs pour chaque invitation reçue
      this.friendsSuggested.forEach(async (suggested) => {
        if (suggested.friend_uid) {
          suggested.commonFriendsCount = await this.friendService.getCommonFriendsCount(
            suggested.friend_uid
          );
        }
      });
    });

    this.friendGroupsSubscrition = this.friendGroups$.subscribe(
      (friendGroups) => {
        this.friendGroups = friendGroups;
        console.log('Friend Groups  ', friendGroups);
      }
    );
  }

  async ngOnInit() {
    // Bug Android. Authorization is not prompted at launch time. Init on Contacts page for Android
    // if (this.platform.is('android')) {
    //   this.friendService.initContacts();
    // }
    if (this.userSvc.userInfo?.firstConnexion) {
      const { value } = await Preferences.get({ key: this.userSvc.helperKey(ShowHelper.FRIENDS) });
      if (!value) {
        this.showHelper = true;
        const modal = await this.modalCtrl.create({
          component: HelperComponent,
          componentProps: {
            showHelper: ShowHelper.FRIENDS,
          },
        });
        modal.present();

        await Preferences.set({
          key: this.userSvc.helperKey(ShowHelper.FRIENDS),
          value: 'SHOWN',
        });
      }
    }
  }

  ngOnDestroy() {
    this.friendsSubscrition.unsubscribe();
  }

  async ionViewWillEnter() {
    // Consommer le flag posé par la page Notifications avant la navigation.
    // Le constructeur ne tourne qu'une fois (tabs), donc c'est ici qu'on agit.
    if (this.friendService.pendingOpenSegment) {
      this.selectSegment = this.friendService.pendingOpenSegment;
      this.friendService.pendingOpenSegment = null;
    }

    const uids = this.friends
      .map((f) => f.friend_uid)
      .filter((uid): uid is string => !!uid);

    // Clé de cache : jour courant + liste triée des UIDs (détecte ajout/suppression d'ami)
    const today = new Date().toISOString().slice(0, 10);
    const uidsKey = uids.slice().sort().join(',');
    const cacheHit =
      this._dyspoCache !== null &&
      this._dyspoCache.date === today &&
      this._dyspoCache.key === uidsKey;

    // Résolution des bulles dyspo : cache ou requêtes Firestore parallèles
    const dyspoPromise = cacheHit
      ? Promise.resolve(this._dyspoCache!.map)
      : uids.length > 0
        ? this.agendaSvc.getTodayDyspos(uids)
        : Promise.resolve(new Map<string, UserDyspoStatus>());

    // getAllOtherUsers et getTodayDyspos partent EN PARALLÈLE
    const [users, dyspoMap] = await Promise.all([
      this.userSvc.getAllOtherUsers(),
      dyspoPromise,
    ]);

    this.allOtherUsers = users;

    if (!cacheHit) {
      this._dyspoCache = { date: today, key: uidsKey, map: dyspoMap };
    }

    this.friendTodayDyspoMap = dyspoMap;
  }

  promptDeleteFriend(friend: Friend, i: number) {
    this.alertCtrl
      .create({
        header: 'Suppression',
        message: 'Etes-vous sur de vouloir retirer cet ami de votre liste ?',

        buttons: [
          {
            text: 'Annuler',
            handler: (data: any) => {
              console.log('Canceled', data);
              const slidingItem = document.getElementById(
                'slidingItem' + i
              ) as any;
              slidingItem.close();
            },
          },
          {
            text: 'Oui',
            handler: (data: any) => {
              const slidingItem = document.getElementById(
                'slidingItem' + i
              ) as any;
              this.deleteFriend(friend, slidingItem);
            },
          },
        ],
      })
      .then((res) => {
        res.present();
      });
  }

  /** Annule une demande d'ami envoyée (supprime les deux fiches d'invitation) */
  async cancelFriendRequest(friend: Friend) {
    try {
      await this.friendService.deleteFriend(friend, null);
      this.utils.showToast('Demande annulée');
    } catch {
      this.utils.showToastError("Impossible d'annuler la demande, réessayez");
    }
  }

  declineFriendInvit(friend: Friend, i: number) {
    const slidingItem = document.getElementById(
      'slidingItemSuggested' + i
    ) as any;
    this.deleteFriend(friend, slidingItem);
  }

  promptDeleteFriendGroup(friendGroup: FriendGroup, i: number) {
    this.alertCtrl
      .create({
        header: 'Suppression',
        message: 'Etes-vous sur de vouloir supprimer ce groupe ?',

        buttons: [
          {
            text: 'Annuler',
            handler: (data: any) => {
              console.log('Canceled', data);
              const slidingItem = document.getElementById(
                'slidingItemGroup' + i
              ) as any;
              slidingItem.close();
            },
          },
          {
            text: 'Oui',
            handler: (data: any) => {
              const slidingItem = document.getElementById(
                'slidingItemGroup' + i
              ) as any;
              this.deleteFriendGroup(friendGroup, slidingItem);
            },
          },
        ],
      })
      .then((res) => {
        res.present();
      });
  }

  async deleteFriend(friend: Friend, listElement: any) {
    const animationDeleteItem = this.animationCtrl
      .create()
      .addElement(listElement)
      .duration(600)
      .iterations(1)
      .fromTo('height', '100px', 0)
      .fromTo('transform', 'translateX(0px)', 'translateX(-1050px)')
      .fromTo('opacity', 1, 0);

    animationDeleteItem.play();
    this.friendService.deleteFriend(friend, listElement);
    this.utils.showToast('Ami supprimé');
  }

  async deleteFriendGroup(friendGroup: FriendGroup, listElement: any) {
    console.log('Delete group');
    const animationDeleteItem = this.animationCtrl
      .create()
      .addElement(listElement)
      .duration(600)
      .iterations(1)
      .fromTo('height', '100px', 0)
      .fromTo('transform', 'translateX(0px)', 'translateX(-1050px)')
      .fromTo('opacity', 1, 0);

    animationDeleteItem.play();
    this.friendService.deleteFriendGroup(friendGroup, listElement);
    this.utils.showToast('Groupe supprimé');
  }

  goToChat(friend: AppUser | undefined, event: any) {
    event.stopPropagation();
    console.log('goToChat', friend);

    if (friend) {
      const navigationExtras: NavigationExtras = {
        state: {
          friend_uid: friend.uid,
          friendAvatar: friend.avatarPath,
          friendUsername: friend.firstname + ' ' + friend.lastname,
        },
      };
      this.route.navigate(['chatroom'], navigationExtras);
    }
  }

  showAgenda(friend: AppUser, event: any) {
    event.stopPropagation();
    // Depuis la recherche, on reçoit un AppUser sans userData imbriqué.
    // La page agenda lit friend.userData.* → on normalise en Friend-like si besoin.
    const normalized = (friend as any).userData
      ? friend
      : { ...(friend as any), userData: friend, friend_uid: (friend as any).uid };

    const navigationExtras: NavigationExtras = {
      state: { friend: normalized },
    };

    this.navCtrl.navigateForward('agenda/friend', navigationExtras);
  }

  showFriendGroup(friendGroup: FriendGroup, event: any) {
    event.stopPropagation();
    const navigationExtras: NavigationExtras = {
      state: {
        friendGroup,
      },
    };
    this.navCtrl.navigateForward('create-group/edit', navigationExtras);
  }

  async openFriendGroupForm() {
    this.navCtrl.navigateForward('create-group/new');
  }

  async confirmFriendInvitation(friend: AppUser, index: number, event: any) {
    event.stopPropagation();
    const slidingItem = document.getElementById('slidingItem' + index) as any;
    this.animateForward(document.querySelector('#add' + index), slidingItem);
    this.friendService.addFriend(friend);
  }

  animateForward(element: any, listElement: any) {
    const animation = this.animationCtrl
      .create()
      .addElement(element)
      .duration(500)
      .iterations(1)
      .keyframes([
        { offset: 0, transform: 'scale(1) rotate(0)' },
        { offset: 0.5, transform: 'scale(1.2) rotate(360deg)' },
        { offset: 1, transform: 'scale(0.1) rotate(360deg)' },
      ]);

    animation.play();

    const animationDeleteItem = this.animationCtrl
      .create()
      .addElement(listElement)
      .duration(600)
      .iterations(1)
      .fromTo('height', '100px', 0)
      .fromTo('transform', 'translateX(0px)', 'translateX(-1050px)')
      .fromTo('opacity', 1, 0);

    animation.onFinish(() => {
      animationDeleteItem.play();
      this.utils.showToastSuccess('Ami ajouté');
    });
  }

  clearAutocomplete() {
    this.autocompleteItems = [];
    this.inputSearch = '';
  }

  updateSearchResults() {
    const pattern = this.inputSearch;
    if (pattern === '') {
      this.autocompleteItems = [];
      return;
    } else if (pattern && pattern.length > 2) {
      // Chaque mot tapé doit se trouver dans le prénom ou le nom, dans n'importe quel ordre
      const words = this.normalizeName(pattern).split(' ');
      this.autocompleteItems = this.allOtherUsers.filter((user) => {
        const name = this.normalizeName(`${user.firstname ?? ''} ${user.lastname ?? ''}`);
        return words.every((word) => name.includes(word));
      });
      this.autocompleteItems.forEach((user) => {
        user.is_my_friend = this.friendService.isMyFriend(user.uid);
        console.log(user);
      });
      console.log('Results ', this.autocompleteItems);
    }
  }

  /** Minuscules, sans accents ni espaces en trop */
  private normalizeName(text: string): string {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }

  /** Ami ayant accepté : une demande en attente ne donne pas accès au calendrier */
  isConfirmedFriend(uid: string): boolean {
    return this.friendService.getFriendStatus(uid) === FriendStatus.FRIEND;
  }

  inviteFriend(user: AppUser) {
    this.autocompleteItems = [];
    this.inputSearch = '';
    this.friendService.invite(user, true);
  }

  _groupContactsByAlphabet(contacts: Friend[]) {
    return contacts.reduce((groups: any, contact) => {
      const letter = contact.userData!.lastname!.charAt(0).toUpperCase();
      groups[letter] = groups[letter] || [];
      groups[letter].push(contact);
      return groups;
    }, {});
  }

  groupContactsByAlphabet(contacts: Friend[]) {
    const groups: any = {};
    contacts.forEach((contact) => {
      const letter = (contact.userData?.firstname ?? '').charAt(0).toUpperCase() || '#';
      groups[letter] = groups[letter] || [];
      groups[letter].push(contact);
    });
    return Object.keys(groups)
      .sort((a, b) => a.localeCompare(b, 'fr'))
      .map((letter) => ({ letter, contacts: groups[letter] }));
  }

  getMembreLabel(nb: number) {
    if (nb > 1) {
      return nb + ' membres';
    } else {
      return nb + ' membre';
    }
  }
}
