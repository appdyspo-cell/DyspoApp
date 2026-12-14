import { Component, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { AuthService } from 'src/app/services/auth.service';
import { UtilsService } from 'src/app/services/utils.service';

/** Pop-up « Mot de passe oublié » : à ouvrir avec les options LIGHTBOX_MODAL */
@Component({
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.component.html',
  // Même habillage que les pop-up d'aide
  styleUrls: ['../../../components/helper/helper.component.scss', './forgot-password.component.scss'],
  standalone: false,
})
export class ForgotPasswordComponent {
  @Input() email = '';
  sending = false;
  /** Adresse à laquelle la demande a été envoyée : affiche la confirmation */
  sentTo = '';

  constructor(
    private modalCtrl: ModalController,
    private authService: AuthService,
    private utils: UtilsService
  ) {}

  dismiss() {
    this.modalCtrl.dismiss();
  }

  async send() {
    if (this.sending) return;
    const email = (this.email || '').trim();
    if (!this.utils.validateEmail(email)) {
      this.utils.showToastError("L'adresse email n'est pas valide.");
      return;
    }
    this.sending = true;
    try {
      await this.authService.resetPw(email);
      this.sentTo = email;
    } catch (err: any) {
      this.utils.showFirebaseError(err);
    } finally {
      this.sending = false;
    }
  }
}
