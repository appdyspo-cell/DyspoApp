import { Component, Input, OnInit } from '@angular/core';
import {
  ModalController,
  PopoverController,
} from '@ionic/angular';
import { ChatService } from 'src/app/services/chat.service';
import { UtilsService } from 'src/app/services/utils.service';
import { ReportComponent } from '../report/report.component';
import { Chatroom, WarnReportGroup } from 'src/app/models/models';
@Component({
    selector: 'app-chat-menu',
    templateUrl: './chat-menu.component.html',
    styleUrls: ['./chat-menu.component.scss'],
    standalone: false
})
export class ChatMenuComponent implements OnInit {
  @Input() friend_id!: string;
  @Input() username!: string;
  @Input() my_chatroom!: Chatroom;
  @Input() can_quit!: boolean;
  notificationsIcon: any;
  notifLabel: any;

  constructor(
    private popCtrl: PopoverController,
    private utils: UtilsService,
    private modalCtrl: ModalController,
    private chatSvc: ChatService
  ) {}

  ngOnInit() {
    console.log('my chatroom ', this.my_chatroom);
  }

  async requestBlock() {
    this.popCtrl.dismiss();
    const confirmed = await this.utils.confirmAction({
      title: 'Voulez-vous vraiment bloquer cet utilisateur ?',
      icon: 'ban-outline',
      confirmText: 'Oui',
      cancelText: 'Non',
    });
    if (confirmed) this.blockUser();
  }

  blockUser() {
    console.log('block User');
    this.chatSvc
      .blockUser(this.friend_id)
      .then((res) => {
        this.utils.showToast("L'utilisateur a été bloqué");
      })
      .catch((err) => {
        this.utils.showToastError(err);
      });
  }

  requestDelete() {
    this.popCtrl.dismiss();
  }

  async quitEvent() {
    const confirmed = await this.utils.confirmAction({
      title: 'Quitter le groupe',
      icon: 'exit-outline',
      message: "Voulez-vous vraiment quitter ce groupe ? Ceci effacera l'événement de votre agenda.",
      confirmText: 'Quitter',
    });
    if (confirmed) this.confirmQuitEvent();
  }
  confirmQuitEvent() {
    this.popCtrl.dismiss({ friend: undefined }, 'quitevent');
  }

  async requestReport() {
    this.popCtrl.dismiss({ friend: undefined }, 'warnreportgroup');

    // const modal = await this.modalCtrl.create({
    //   component: ReportComponent,
    //   cssClass: 'transparent-modal',
    //   componentProps: {
    //     user_id: this.friend_id,
    //   },
    // });
    // modal.present();
    // const { data, role } = await modal.onWillDismiss();

    // console.log(data);
    // if (role === 'confirm') {
    // }
    //  modal.onDidDismiss().then(data=>{
    //   console.log(data.data.friendListDocReturned);
    //   friendListDoc = data.data.friendListDocReturned;
    //  });
  }

  toggleNotifications() {
    this.popCtrl.dismiss(
      { my_chatroom: this.my_chatroom },
      'togglenotifications'
    );
  }

  quitChat() {
    this.popCtrl.dismiss(undefined, 'quitchat');
  }
}
