import { Component, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { LIGHTBOX_MODAL } from '../lightbox-modal';

export interface ChoiceOption<T = any> {
  value: T;
  label: string;
  /** Précision affichée en petit sous le libellé */
  hint?: string;
}

/** Choix dans une liste, en lightbox : toucher une ligne la choisit et ferme. Voir chooseInModal(). */
@Component({
  selector: 'app-choice-modal',
  templateUrl: './choice-modal.component.html',
  // Même habillage que les pop-up d'aide
  styleUrls: ['../helper/helper.component.scss', './choice-modal.component.scss'],
  standalone: false,
})
export class ChoiceModalComponent {
  @Input() title = '';
  @Input() icon = 'list-outline';
  @Input() options: ChoiceOption[] = [];
  @Input() value: any;

  constructor(private modalCtrl: ModalController) {}

  dismiss() {
    this.modalCtrl.dismiss(undefined, 'cancel');
  }

  choose(option: ChoiceOption) {
    this.value = option.value;
    this.modalCtrl.dismiss(option.value, 'confirm');
  }
}

/** Ouvre le choix ; renvoie la valeur choisie, ou undefined si le pop-up est fermé sans choisir */
export async function chooseInModal<T>(
  modalCtrl: ModalController,
  props: { title: string; icon?: string; options: ChoiceOption<T>[]; value?: T }
): Promise<T | undefined> {
  const modal = await modalCtrl.create({
    ...LIGHTBOX_MODAL,
    component: ChoiceModalComponent,
    componentProps: props,
  });
  await modal.present();
  // Attend la fermeture complète : l'appelant peut ensuite fermer la modale du dessous
  const { data, role } = await modal.onDidDismiss<T>();
  return role === 'confirm' ? data : undefined;
}
