import { Component, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';

/**
 * Pop-up en lightbox : question à deux réponses, message simple (un seul bouton) ou saisie
 * d'un texte. À ouvrir avec UtilsService : confirmAction(), showAlert…() ou promptTextarea().
 */
@Component({
  selector: 'app-confirm-modal',
  templateUrl: './confirm-modal.component.html',
  // Même habillage que les pop-up d'aide
  styleUrls: ['../helper/helper.component.scss', './confirm-modal.component.scss'],
  standalone: false,
})
export class ConfirmModalComponent {
  @Input() title = '';
  @Input() message = '';
  @Input() icon = 'help-outline';
  /** Illustration au-dessus du message */
  @Input() image = '';
  @Input() confirmText = 'OK';
  /** Vide : pas de second bouton */
  @Input() cancelText = '';
  /** Renseigné : affiche une zone de saisie, obligatoire pour valider */
  @Input() placeholder = '';

  text = '';

  constructor(private modalCtrl: ModalController) {}

  answer(confirmed: boolean) {
    this.modalCtrl.dismiss(this.text.trim(), confirmed ? 'confirm' : 'cancel');
  }
}
