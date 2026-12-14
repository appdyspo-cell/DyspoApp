import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  ViewRef,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CameraSource } from '@capacitor/camera';
import {
  IonContent,
  ModalController,
  NavController,
  PopoverController,
} from '@ionic/angular';
import { format, isSameDay, parseISO } from 'date-fns';
import { cloneDeep, reduce } from 'lodash';
import { Subscription, take } from 'rxjs';
import { ChatMenuComponent } from 'src/app/components/chat-menu/chat-menu.component';
import { LIGHTBOX_MODAL } from 'src/app/components/lightbox-modal';
import { DyspoViewerComponent } from 'src/app/components/dyspo-viewer/dyspo-viewer.component';
import { AttachmentPreviewComponent, AttachmentPreviewResult } from 'src/app/components/attachment-preview/attachment-preview.component';
import { HELPER_MODAL } from 'src/app/components/helper/helper-modal';
import { Preferences } from '@capacitor/preferences';
import {
  AgendaEvent,
  AppUser,
  AppUserWithEvents,
  ChatMessage,
  Chatroom,
  WarnReportMsg,
  WarnReportMsgStatus,
  UserDyspoStatus,
  WarnReportGroup,
  WarnReportGroupStatus,
  ReportType,
  AgendaEventType,
  ShowHelper,
} from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { CalendarService } from 'src/app/services/calendar.service';
import { ChatService, GetMessagesResult } from 'src/app/services/chat.service';
import { FriendsService } from 'src/app/services/friends.service';
import { MediaService } from 'src/app/services/media.service';
import { UserService } from 'src/app/services/user.service';
import { environment } from 'src/environments/environment';
import { Keyboard } from '@capacitor/keyboard';
import { Device, DeviceInfo } from '@capacitor/device';
import { UtilsService } from 'src/app/services/utils.service';
import { NotificationService } from 'src/app/services/notification.service';
import { AgendaEventInfoComponent } from 'src/app/components/agenda-event-info/agenda-event-info.component';
import { fr } from 'date-fns/locale';
import { QueryDocumentSnapshot, DocumentData } from '@angular/fire/firestore';
import { UserInfoMenuComponent } from 'src/app/components/user-info-menu/user-info-menu.component';
import { StatusPickerComponent } from 'src/app/calendar/components/status-picker.component';
import { FriendProfileComponent } from 'src/app/components/friend-profile/friend-profile.component';
import { getDate, getMonth, getYear } from 'date-fns';
@Component({
    selector: 'app-group-chatting',
    templateUrl: './group-chatting.page.html',
    styleUrls: ['./group-chatting.page.scss'],
    standalone: false
})
export class GroupChattingPage implements OnInit, OnDestroy {
  UserDyspoStatus = UserDyspoStatus;
  AgendaEventType = AgendaEventType;

  @ViewChild(IonContent) content!: IonContent;
  @ViewChild('txtInput') txtInput!: ElementRef;
  @ViewChild('popoverUserEvents') popoverUserEvents: any;
  loading = false;

  allIsLoaded = false;
  //Maximum of messages per batch
  limit = 50;
  //Maximum of messages can be displayed
  maxMsg = 150;

  paramData: any;
  msgList: ChatMessage[] = [];
  viewType: string = '';
  agendaEvent: AgendaEvent;
  msgSelected: ChatMessage | undefined;
  userInput = '';
  my_uid!: string;
  my_avatar!: string;
  messagesSubscription!: Subscription;
  member_infos: AppUser[] = [];
  member_infos_obj: Record<string, AppUser> = {};
  defaultAvatar = 'assets/img/user.jpg';
  deviceInfo!: DeviceInfo;
  display_date_1: string | undefined;
  display_date_2: string | undefined;
  firstVisibleMessageDoc:
    | QueryDocumentSnapshot<DocumentData, DocumentData>
    | undefined;
  
  principalEmojis = ['😂', '😍', '🤔', '👍', '❤️', '😊', '😭', '👏', '🔥', '🎉', '😎', '🙏', '💯', '✨'];
  emojiCategories = [
    {
      label: 'Smileys',
      icon: 'happy-outline',
      emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🤩', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '☹️', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗', '🤔', '🤭', '🤫', '🤥', '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐', '🥴', '🤢', '🤮', '🤧', '🥵', '🥶', '😷', '🤒', '🤕', '🤑', '🤠', '😈', '👿', '👹', '👺', '🤡', '💩', '👻', '💀', '☠️', '👽', '👾', '🤖', '🎃', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾']
    },
    {
      label: 'Gestes',
      icon: 'hand-left-outline',
      emojis: ['👋', '🤚', '🖐', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦵', '🦿', '🦶', '👂', '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁', '👅', '👄', '💋', '🩸']
    },
    {
      label: 'Cœurs',
      icon: 'heart-outline',
      emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟']
    },
    {
      label: 'Animaux',
      icon: 'paw-outline',
      emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐽', '🐸', '🐵', '🙈', '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🦗', '🕷', '🕸', '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🐆', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🐫', '🦒', '🦘', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🐐', '🦌', '🐕', '🐩', '🦮', '🐕‍🦺', '🐈', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊', '🐇', '🦝', '🦨', '🦡', '🦦', '🦥', '🐁', '🐀', '🐿', '🦔']
    },
    {
      label: 'Nourriture',
      icon: 'fast-food-outline',
      emojis: ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌽', '🥕', '🧄', '🧅', '🥔', '🍠', '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈', '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🦴', '🌭', '🍔', '🍟', '🍕', '🥪', '🥙', '🧆', '🌮', '🌯', '🥗', '🥘', '🥫', '🍝', '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🦪', '🍤', '🍙', '🍚', '🍘', '🍥', '🥠', '🥮', '🍢', '🍡', '🍧', '🍨', '🍦', '🥧', '🧁', '🍰', '🎂', '🍮', '🍭', '🍬', '🍫', '🍿', '🍩', '🍪', '🌰', '🥜', '🍯', '🥛', '🍼', '☕️', '🍵', '🥤', '🍶', '🍺', '🍻', '🥂', '🍷', '🥃', '🍸', '🍹', '🧉', '🍾', '🧊']
    },
    {
      label: 'Activités',
      icon: 'football-outline',
      emojis: ['⚽️', '🏀', '🏈', '⚾️', '🥎', '🎾', '🏐', '🏉', '🥏', '🎱', '🪀', '🏓', '🏸', '🏒', '🏑', '🥍', '🏏', '🥅', '⛳️', '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🛹', '🛷', '⛸', '🥌', '🎿', '⛷', '🏂', '🏋️‍♀️', '🤼‍♂️', '🤸‍♀️', '⛹️‍♂️', '🤺', '🤾‍♀️', '🏌️‍♂️', '🏇', '🧘‍♀️', '🏄‍♂️', '🏊‍♂️', '🤽‍♂️', '🚣‍♂️', '🧗‍♀️', '🚵‍♂️', '🚴‍♂️', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖', '🏵', '🎫', '🎟', '🎭', '🎨', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎺', '🎸', '🪕', '🎻', '🎲', '♟', '🎯', '🎳', '🎮', '🎰', '🧩']
    },
    {
      label: 'Voyage',
      icon: 'car-outline',
      emojis: ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎', '🚓', '🚑', '🚒', '🚐', '🚚', '🚛', '🚜', '🛵', '🏍', '🛺', '🚲', '🛴', '🛹', '🚏', '🛣', '🛤', '⛽️', '🚨', '🚥', '🚦', '🛑', '🚧', '⚓️', '⛵️', '🛶', '🚤', '🛳', '⛴', '🛥', '🚢', '✈️', '🛩', '🛫', '🛬', '🪂', '💺', '🚁', '🚟', '🚠', '🚡', '🛰', '🚀', '🛸', '🪐', '🌠', '🌌', '⛱', '🎆', '🎇', '🎑', '🏙', '🌆', '🌅', '🌇', '🌃', '🌉', '🌁']
    }
  ];
  selectedEmojiCategory = 'Smileys';
  showEmojiPicker = false;
  lastClickTime = 0;
  lastClickedMsgUid = '';
  private singleClickTimer: any;

  constructor(
    private navCtrl: NavController,
    private activatedRoute: ActivatedRoute,
    private popCtrl: PopoverController,
    private router: Router,
    private chatSvc: ChatService,
    private userSvc: UserService,
    private agendaSvc: AgendaService,
    private friendsSvc: FriendsService,
    private mediaSvc: MediaService,
    private modalCtrl: ModalController,
    private utils: UtilsService,
    private notificationsSvc: NotificationService,
    private changeDetectorRef: ChangeDetectorRef,
    private calendarSvc: CalendarService
  ) {
    this.agendaEvent =
      this.router.getCurrentNavigation()?.extras.state?.['agendaEvent'];
    console.log('Agenda Event', this.agendaEvent);
    this.my_uid = this.userSvc.userInfo?.uid!;
    this.my_avatar = this.userSvc.userInfo?.avatarPath!;
    //Display dates
    if (
      isSameDay(this.agendaEvent.start_date_ts, this.agendaEvent.end_date_ts)
    ) {
      this.display_date_1 =
        'Le ' +
        format(parseISO(this.agendaEvent.startISO), 'iii dd MMM', {
          locale: fr,
        }) +
        ' à ' +
        format(parseISO(this.agendaEvent.startISO), 'HH:mm', {
          locale: fr,
        });
    } else {
      // Format court : les deux dates doivent tenir sur une ligne de l'en-tête
      this.display_date_1 = format(parseISO(this.agendaEvent.startISO), 'dd MMM HH:mm', { locale: fr });
      this.display_date_2 = format(parseISO(this.agendaEvent.endISO), 'dd MMM HH:mm', { locale: fr });
    }
  }

  ngOnDestroy(): void {
    if (this.messagesSubscription) {
      this.messagesSubscription.unsubscribe();
    }
  }

  async ngOnInit() {
    this.deviceInfo = await Device.getInfo();

    if (this.userSvc.userInfo?.firstConnexion) {
      const { value } = await Preferences.get({ key: this.userSvc.helperKey(ShowHelper.GROUP_CHAT) });
      if (!value) {
        const modal = await this.modalCtrl.create({
          ...HELPER_MODAL,
          componentProps: { showHelper: ShowHelper.GROUP_CHAT },
        });
        modal.present();
        await Preferences.set({ key: this.userSvc.helperKey(ShowHelper.GROUP_CHAT), value: 'SHOWN' });
      }
    }

    // Messages
    this.chatSvc.removeListenMessages();
    const fetchedMessages: GetMessagesResult = await this.chatSvc.getMessages(
      this.agendaEvent
    );
    this.msgList = fetchedMessages.messages;
    // Tout tient dans le premier lot : rien de plus ancien à charger
    this.allIsLoaded = fetchedMessages.messages.length < this.limit;

    this.firstVisibleMessageDoc = fetchedMessages.firstVisibleMessageDoc;
    console.log('First visible msg ', this.firstVisibleMessageDoc?.data());
    // Sans réseau, le compteur ne peut pas être remis à zéro : on affiche quand même la discussion
    await this.chatSvc.resetCount(this.agendaEvent).catch((err) => console.log('ERR resetCount:', err));
    this.markVisibleMessagesRead();
    this.scrollDown();
    this.chatSvc.listenMessages(this.agendaEvent);

    this.messagesSubscription = this.chatSvc.messages$.subscribe((data) => {
      // Le service ne suit que les derniers messages : on garde les plus anciens déjà chargés
      const oldestMs = data.messages[0]?.time_ms;
      const older = this.msgList.filter((msg) => msg.time_ms < oldestMs);
      this.msgList = [...older, ...data.messages];
      this.changeDetectorRef.detectChanges();

      //Wait the last message Set zero to unread msgs
      if (data.action === 'ADDED') {
        let lastMessage: ChatMessage | undefined;
        if (data.messages?.length > 0) {
          lastMessage = data.messages[data.messages.length - 1];
        }
        this.chatSvc.markLastMessageRead(this.agendaEvent, lastMessage);
        if (lastMessage) {
          this.chatSvc.markMessageRead(lastMessage, this.agendaEvent);
        }
        this.scrollDown();
      } else if (data.action === 'MODIFIED') {
        console.log('Modified');
      }
    });

    // Infos on members confirmed of the chat
    this.member_infos = await this.userSvc.getUserInfos(
      this.agendaEvent.members_uid
    );

    // transform
    this.member_infos_obj = this.member_infos.reduce((acc, user: AppUser) => {
      acc[user.uid as string] = user;
      return acc;
    }, {} as Record<string, AppUser>);

    // Get dyspos

    for (let member of this.member_infos) {
      // Dyspos
      const dyspo = (
        await this.agendaSvc.getDyspos([member.uid], this.agendaEvent)
      )[0];
      const dyspoStatus = dyspo.friend_dyspo;
      // Hydrate AppUser with dyspo status
      member.dyspoStatus = dyspoStatus;

      // Is he my friend ?
      for (let member of this.member_infos) {
        member.is_my_friend = this.friendsSvc.isMyFriend(member.uid);
      }
    }
  }

  /** Discussion à 3 participants ou plus : on affiche la photo de l'auteur des messages reçus */
  get isGroupChat(): boolean {
    return (this.agendaEvent?.members_uid?.length || 0) >= 3;
  }

  /** Premier message visible d'une série consécutive du même auteur */
  isFirstOfSeries(index: number): boolean {
    const sender = this.msgList[index]?.sender;
    for (let j = index - 1; j >= 0; j--) {
      const prev = this.msgList[j];
      if (prev.is_deleted || prev.deleted_by?.includes(this.my_uid)) continue;
      return prev.sender !== sender;
    }
    return true;
  }

  private markVisibleMessagesRead() {
    for (const msg of this.msgList) {
      this.chatSvc.markMessageRead(msg, this.agendaEvent);
    }
  }

  getReadByLabel(msg: ChatMessage): string {
    if (!msg.read_by || msg.read_by.length === 0) return 'Envoyé';
    const names = msg.read_by
      .map((uid) => this.member_infos_obj?.[uid]?.firstname)
      .filter((name) => !!name);
    return names.length > 0 ? `Lu par ${names.join(', ')}` : 'Lu';
  }

  async openMenu(ev: any) {
    const can_quit = this.agendaEvent.admin_uid !== this.userSvc.userInfo?.uid;

    const modal = await this.popCtrl.create({
      component: ChatMenuComponent,
      componentProps: {
        friend_id: null,
        username: null,
        can_quit,
        my_chatroom: this.agendaEvent['user_' + this.my_uid] as Chatroom,
      },
      translucent: true,
      event: ev,
      mode: 'md',
      cssClass: 'chat-menu-popover',
    });

    modal.present();

    const { data, role } = await modal.onWillDismiss();

    if (role === 'quitevent') {
      if (this.agendaEvent.admin_uid === this.userSvc.userInfo?.uid) {
        this.utils.showAlert(
          "Vous devez d'abord désigner un nouvel administrateur avant de quitter cet événement"
        );
        return;
      }
      this.utils.showLoader();
      this.agendaSvc
        .quitEvent(this.agendaEvent)
        .then((res) => {
          this.utils.hideLoader();
          this.navCtrl.pop();
        })
        .catch((err) => {
          this.utils.showToastError(err);
        });
    } else if (role === 'togglenotifications') {
      const my_chatroom = data['my_chatroom'] as Chatroom;
      my_chatroom.isNotifications = !my_chatroom.isNotifications;
      console.log('My new chatroom', my_chatroom);
      console.log('My new chatroom', this.agendaEvent);
      this.chatSvc.toggleUserNotification(
        this.agendaEvent,
        my_chatroom.isNotifications
      );
    } else if (role === 'warnreportgroup') {
      this.reportGroup();
    } else if (role === 'quitchat') {
      this.navCtrl.pop();
    }
  }

  ionViewWillLeave() {
    this.chatSvc.removeListenMessages();
  }

  async sendMsg() {
    console.log('Send msg');
    this.setViewType('');

    if (this.userInput.trim() !== '') {
      const timeMoment = format(new Date(), 'dd/MM/yyyy HH:mm');
      const d = new Date();

      const message: ChatMessage = {
        sender: this.my_uid,
        time: timeMoment,
        time_ms: d.getTime(),
        message: this.userInput,
        uid: 'msg_' + d.getTime(),
        date_ISO: d.toISOString(),
        read_by: [],
        deleted_by: [],
      };

      this.chatSvc.sendMsg(message, this.agendaEvent);

      this.notificationsSvc.sendMessageInGroup(
        this.agendaEvent.uid!,
        this.userInput
      );
      this.userInput = '';
      if (this.deviceInfo.platform !== 'web') {
        Keyboard.hide();
      }
      //this.txtInput.nativeElement.blur();
      this.scrollDown();
      /*setTimeout(() => {
        this.senderSends();
      }, 500);*/
    }
    //this.show = false;
  }

  async getMore() {
    if (!this.firstVisibleMessageDoc || this.allIsLoaded) {
      this.loading = false;
      return;
    }
    this.loading = true;

    let previous: GetMessagesResult | undefined;
    try {
      previous = await this.chatSvc.getPreviousMessages(
        this.agendaEvent,
        this.firstVisibleMessageDoc
      );
    } catch (e) {
      console.error('getMore', e); // pas de réseau : on réessaiera au prochain défilement
    }

    this.loading = false;
    // Firestore peut répondre hors zone Angular : sans cela le chargement resterait affiché
    if ((this.changeDetectorRef as ViewRef).destroyed) return;
    if (!previous) {
      this.changeDetectorRef.detectChanges();
      return;
    }

    this.allIsLoaded = previous.messages.length < this.limit;
    this.firstVisibleMessageDoc = previous.firstVisibleMessageDoc;
    const firstMessageOfListUid = this.msgList[0]?.uid;
    this.msgList = previous.messages.concat(this.msgList);
    this.changeDetectorRef.detectChanges();
    if (previous.messages.length === 0 || !firstMessageOfListUid) return;

    setTimeout(() => {
      const elt = window.document.getElementById(firstMessageOfListUid);
      if (elt) {
        const yPosition = elt.getBoundingClientRect().y;
        this.content.scrollToPoint(0, yPosition - 150, 250);
      }
    }, 20);
  }

  onScroll(event: any): void {
    //console.log('onScroll', event);
    if (
      this.loading ||
      !this.firstVisibleMessageDoc ||
      this.msgList.length >= this.maxMsg ||
      this.allIsLoaded
    ) {
      // console.log(
      //   'loading:' +
      //     this.loading +
      //     ' Msg:' +
      //     this.msgList.length +
      //     ' allIsLoaded:' +
      //     this.allIsLoaded
      // );
      return;
    } else {
      if (event.detail.scrollTop === 0) {
        this.loading = true;
        setTimeout(() => {
          this.getMore();
        }, 200);
      }
    }
  }

  scrollDown() {
    setTimeout(() => {
      this.content.scrollToBottom(500);
    }, 350);
  }

  async deleteMsg(ev: any) {
    //Is it the last message of the discussion ?
    const isLastMessage =
      this.msgList.indexOf(this.msgSelected!) === this.msgList.length - 1;

    console.log('is last message? ', isLastMessage);
    const confirmed = await this.utils.confirmAction({
      title: 'Voulez-vous supprimer ce message ?',
      icon: 'trash-outline',
      confirmText: 'Oui',
      cancelText: 'Non',
    });
    if (confirmed && this.msgSelected) {
      this.chatSvc.deleteMessage(
        this.msgSelected,
        this.agendaEvent,
        isLastMessage
      );
      this.msgSelected = undefined;
    }
  }

  onMsgSelected(msg: ChatMessage) {
    this.msgSelected = msg;
  }

  async reportMsg(ev: any) {
    const confirmed = await this.utils.confirmAction({
      title: 'Voulez-vous signaler ce message ?',
      icon: 'flag-outline',
      confirmText: 'Oui',
      cancelText: 'Non',
    });
    if (confirmed && this.msgSelected !== undefined) {
        const my_id = this.my_uid;
        const now = new Date();
        const now_ISO = now.toISOString();
        const senderInfo = (
          await this.userSvc.getUserInfos([this.msgSelected.sender])
        )[0];
        const report_data: WarnReportMsg = {
          uid: 'report_msg_' + new Date().getTime(),
          msg_uid: this.msgSelected.uid,
          msg_sender_uid: this.msgSelected.sender,
          agenda_event_uid: this.agendaEvent.uid!,
          date_ms: now.getTime(),
          date_ISO: now_ISO,
          from_user_id: my_id,
          report_text: this.msgSelected.message!,
          status: WarnReportMsgStatus.CREATED,
          from_user_data: this.userSvc.userInfo,
          msg_sender_data: senderInfo,
          report_type: ReportType.MSG,
        };
        this.msgSelected = undefined;

        this.chatSvc
          .warnReportMsg(report_data)
          .then((res) => {
            this.utils.showAlertSuccess(
              'Signalement envoyé',
              'Le message a été signalé. Votre requête va être examinée.'
            );
          })
          .catch((err) => {
            this.utils.showAlertError(err);
          });
    }
  }

  async reportGroup() {
    const text = await this.utils.promptTextarea({
      title: 'Signaler le groupe',
      icon: 'flag-outline',
      placeholder: 'Décrivez ce qui vous dérange',
      confirmText: 'Envoyer',
    });
    if (text) {
      //const last_five_messages = this.m
      const now = new Date();
      const now_ISO = now.toISOString();
      const report_data: WarnReportGroup = {
        uid: 'report_group_' + new Date().getTime(),
        agenda_event_uid: this.agendaEvent.uid!,
        date_ms: now.getTime(),
        date_ISO: now_ISO,
        from_user_id: this.my_uid,
        report_text: text,
        status: WarnReportGroupStatus.CREATED,
        from_user_data: this.userSvc.userInfo,
        last_five_messages: [],
        members_uid: this.agendaEvent.members_uid,
        report_type: ReportType.GROUP,
      };
      this.chatSvc
        .warnReportGroup(report_data)
        .then((res) => {
          this.utils.showAlertSuccess(
            'Signalement envoyé',
            'Le groupe a été signalé. Votre requête va être examinée.'
          );
        })
        .catch((err) => {
          this.utils.showAlertError(err);
        });
    }
  }

  setViewType(vt: string) {
    this.viewType = vt;
    console.log(this.viewType);
  }
  groupinfo() {
    //this.router.navigate(['./group-info']);
  }

  /** Caméra → aperçu (légende + envoi) */
  async takePhoto() {
    this.viewType = '';
    const photo = await this.mediaSvc.captureChatImage();
    if (!photo) return; // annulé
    await this.previewAndSendPhotos([photo]);
  }

  /** Galerie (plusieurs photos possibles) → aperçu (légende + envoi) */
  async openGallery() {
    this.viewType = '';
    const photos = await this.mediaSvc.pickChatImages(10);
    if (photos.length === 0) return; // annulé
    await this.previewAndSendPhotos(photos);
  }

  /**
   * Aperçu plein écran façon WhatsApp, puis envoi direct à la validation :
   * une photo = un message ; la légende accompagne la première photo.
   */
  private async previewAndSendPhotos(photos: string[]) {
    const modal = await this.modalCtrl.create({
      component: AttachmentPreviewComponent,
      componentProps: { photos, title: this.agendaEvent.title },
      cssClass: 'attachment-preview-modal',
    });
    await modal.present();
    const { data } = await modal.onWillDismiss<AttachmentPreviewResult>();
    if (!data || data.photos.length === 0) return;

    const count = data.photos.length;
    await this.utils.showLoader();
    try {
      const base = Date.now();
      // Upload en parallèle, envoi des messages dans l'ordre choisi
      const urls = await Promise.all(
        data.photos.map((webPath, i) =>
          this.mediaSvc.uploadLocalImage(
            webPath,
            `${environment.firebase_event_root}${this.agendaEvent.uid}/att_${base}_${i}.jpg`
          )
        )
      );
      for (let i = 0; i < urls.length; i++) {
        const d = new Date(base + i); // +1 ms : ordre stable dans la discussion
        const message: ChatMessage = {
          sender: this.my_uid,
          time: format(d, 'dd/MM/yyyy HH:mm'),
          time_ms: d.getTime(),
          message: i === 0 ? data.caption : '',
          uid: 'msg_' + d.getTime(),
          date_ISO: d.toISOString(),
          read_by: [],
          deleted_by: [],
          image: urls[i],
        };
        await this.chatSvc.sendMsg(message, this.agendaEvent);
      }
      this.notificationsSvc.sendMessageInGroup(
        this.agendaEvent.uid!,
        data.caption || (count > 1 ? `📷 ${count} photos` : '📷 Photo')
      );
      this.utils.hideLoader();
      this.scrollDown();
    } catch (e) {
      this.utils.hideLoader();
      this.utils.showToastError("L'envoi des photos a échoué, réessayez");
      console.error('previewAndSendPhotos', e);
    }
  }

  async openImage(msg: ChatMessage, event: any) {
    event?.stopPropagation();
    const modal = await this.modalCtrl.create({
      ...LIGHTBOX_MODAL,
      component: DyspoViewerComponent,
      componentProps: {
        image: msg.image,
      },
    });
    modal.present();
  }

  async onSelectUser(user: AppUserWithEvents, $event: MouseEvent) {
    if (user.uid === this.my_uid) return;

    const modal = await this.modalCtrl.create({
      component: FriendProfileComponent,
      componentProps: {
        user,
        isFriend: user.is_my_friend !== false,
      },
      cssClass: 'friend-profile-modal', // fenêtre centrée, comme depuis la page Amis
    });
    await modal.present();
    const { data } = await modal.onDidDismiss();
    if (data === 'requested') {
      user.is_my_friend = true;
    }
  }

  addToCalendar() {
    this.calendarSvc.promptAddToCalendar(this.agendaEvent);
  }

  eventTypeOf(ev: AgendaEvent): string {
    const isShared = ev.is_multi || (ev.members_uid?.length ?? 0) > 1;
    return ev.type ?? (isShared ? AgendaEventType.NOKIDS : AgendaEventType.SOLO);
  }

  async openEvent() {
    const modal = await this.modalCtrl.create({
      component: AgendaEventInfoComponent,
      componentProps: {
        agendaEvent: this.agendaEvent,
        isInvitation: false,
        isMulti: this.agendaEvent.is_multi,
      },
    });
    modal.present();

    const { data, role } = await modal.onWillDismiss();

    console.log(data);
    if (role === 'confirm') {
    }
  }

  isMsgHiddenForMe(msg: ChatMessage): any {
    if (msg.deleted_by && msg.deleted_by.includes(this.my_uid)) {
      msg.message = 'Effacé';
      // return true;
    }

    //return true;
  }

  presentPopover(e: Event) {
    // this.popover.event = e;
    // this.isOpen = true;
  }

  getInputPlaceholder() {
    return 'Tapez votre message';
  }

  onMsgInputFocused() {
    console.log('on focus');
    this.setViewType('');
  }

  getSenderColor(senderId: string): string {
    const colors = [
      '#e542a3',
      '#9141ac',
      '#1f7aec',
      '#209308',
      '#ff8f2c',
      '#ffb900',
      '#6366f1',
      '#ec4899',
    ];
    let hash = 0;
    if (senderId) {
      for (let i = 0; i < senderId.length; i++) {
        hash = senderId.charCodeAt(i) + ((hash << 5) - hash);
      }
    }
    const index = Math.abs(hash) % colors.length;
    return colors[index];
  }

  toggleEmojiPicker() {
    this.showEmojiPicker = !this.showEmojiPicker;
  }

  addEmoji(emoji: string) {
    this.userInput += emoji;
  }

  handleMessageClick(msg: ChatMessage) {
    const now = Date.now();
    if (this.lastClickedMsgUid === msg.uid && now - this.lastClickTime < 300) {
      // Double tap — heart only, cancel the pending single-click
      clearTimeout(this.singleClickTimer);
      this.msgSelected = undefined;
      this.toggleLike(msg);
      this.lastClickTime = 0;
      this.lastClickedMsgUid = '';
    } else {
      this.lastClickTime = now;
      this.lastClickedMsgUid = msg.uid;
      // Delay single-click so a double-tap can cancel it
      clearTimeout(this.singleClickTimer);
      this.singleClickTimer = setTimeout(() => {
        this.onMsgSelected(msg);
      }, 300);
    }
  }

  toggleLike(msg: ChatMessage) {
    this.chatSvc.likeMessage(msg, this.agendaEvent);
  }

  addReaction(msg: ChatMessage, emoji: string, event: Event) {
    event.stopPropagation();
    // Note: Le backend Dyspo actuel supporte un tableau de likes (string[]).
    // Nous lions l'émoji cliqué à cette mécanique pour ne pas briser la DB.
    this.toggleLike(msg);
    this.msgSelected = undefined;
  }
}
