import { ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { parseISO } from 'date-fns';
import { FriendStatus, UserDyspoStatus } from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { FriendsService } from 'src/app/services/friends.service';
import { SharedEventPreview, ShareService } from 'src/app/services/share.service';
import { UserService } from 'src/app/services/user.service';
import { environment } from 'src/environments/environment';

/**
 * Aperçu d'un événement reçu par lien (dyspo://share/<code>) pour une personne
 * qui n'y est pas invitée : « Demander à participer ».
 */
@Component({
  selector: 'app-shared-event',
  templateUrl: './shared-event.component.html',
  styleUrls: ['./shared-event.component.scss'],
  standalone: false,
})
export class SharedEventComponent implements OnInit {
  @Input() token = '';

  loading = true;
  error = '';
  preview?: SharedEventPreview;
  sending = false;
  alsoFriend = true;
  isFriend = false;
  isMe = false;
  myStatusLabel = '';
  defaultAvatar = environment.DEFAULT_AVATAR;
  /** Fantôme Dyspo, comme dans la fiche d'un événement sans photo */
  defaultEventImage = 'assets/newimg/ajout_photo.jpg';

  constructor(
    private modalCtrl: ModalController,
    private shareSvc: ShareService,
    private agendaSvc: AgendaService,
    private friendsSvc: FriendsService,
    private userSvc: UserService,
    private cdr: ChangeDetectorRef
  ) {}

  async ngOnInit() {
    try {
      this.preview = await this.shareSvc.getSharedEvent(this.token);
      const myUid = this.userSvc.userInfo?.uid;
      this.isMe = this.preview.adminUid === myUid;
      this.isFriend = this.friendsSvc.friends.some(
        (f) => (f.friend_uid || f.uid) === this.preview!.adminUid && f.friend_status !== FriendStatus.NOFRIEND
      );
      // Mon statut ce jour-là, pour aider à décider
      if (myUid && this.preview.startISO) {
        const day = parseISO(this.preview.startISO);
        const status = (await this.agendaSvc.getDysposForDate([myUid], day)).get(myUid);
        const dayName = day.toLocaleDateString('fr-FR', { weekday: 'long' });
        const cap = dayName.charAt(0).toUpperCase() + dayName.slice(1);
        if (status === UserDyspoStatus.DYSPO) this.myStatusLabel = `${cap}, tu es dyspo`;
        else if (status === UserDyspoStatus.DYSPOWITHKIDS) this.myStatusLabel = `${cap}, tu es dyspo with kids`;
        else if (status === UserDyspoStatus.NODYSPO) this.myStatusLabel = `${cap}, tu n'es pas dyspo`;
      }
    } catch (err: any) {
      this.error = String(err?.code || '').includes('not-found')
        ? "Ce lien n'est plus valable. L'organisateur a peut-être désactivé le partage."
        : "Impossible d'ouvrir ce lien pour le moment, réessayez plus tard.";
    }
    this.loading = false;
    this.cdr.detectChanges();
  }

  get kidsClass(): string {
    return (this.preview?.type || '').toLowerCase();
  }

  async requestJoin() {
    if (!this.preview) return;
    this.sending = true;
    try {
      const res = await this.shareSvc.requestJoin(this.token);
      this.preview.state = res.state as any;
      if (res.eventUid) this.preview.eventUid = res.eventUid;
      if (this.alsoFriend && !this.isFriend && !this.isMe) {
        const [admin] = await this.userSvc.getUserInfos([this.preview.adminUid]);
        if (admin) await this.friendsSvc.invite(admin, false).catch(() => {});
      }
    } catch (err) {
      this.error = "La demande n'a pas pu être envoyée, réessayez.";
    } finally {
      this.sending = false;
      this.cdr.detectChanges();
    }
  }

  /** Déjà dans l'événement : la fiche complète est ouverte par app.component */
  openEvent() {
    this.modalCtrl.dismiss({ eventUid: this.preview?.eventUid });
  }

  close() {
    this.modalCtrl.dismiss();
  }
}
