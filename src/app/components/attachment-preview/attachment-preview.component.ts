import { Component, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';

export interface AttachmentPreviewResult {
  /** Chemins locaux (webPath) des photos à envoyer, dans l'ordre */
  photos: string[];
  caption: string;
}

/**
 * Aperçu des photos avant envoi dans une discussion (façon WhatsApp) :
 * grande photo, miniatures (retrait possible), légende et bouton d'envoi avec
 * le nombre de photos. Renvoie AttachmentPreviewResult, ou rien si annulé.
 */
@Component({
  selector: 'app-attachment-preview',
  templateUrl: './attachment-preview.component.html',
  styleUrls: ['./attachment-preview.component.scss'],
  standalone: false,
})
export class AttachmentPreviewComponent {
  @Input() photos: string[] = [];
  /** Titre de la discussion, affiché en haut */
  @Input() title = '';

  selectedIndex = 0;
  caption = '';

  constructor(private modalCtrl: ModalController) {}

  get selectedPhoto(): string | undefined {
    return this.photos[this.selectedIndex];
  }

  select(index: number) {
    this.selectedIndex = index;
  }

  remove(index: number, event: Event) {
    event.stopPropagation();
    this.photos = this.photos.filter((_, i) => i !== index);
    if (this.photos.length === 0) {
      this.cancel();
      return;
    }
    if (this.selectedIndex >= this.photos.length) {
      this.selectedIndex = this.photos.length - 1;
    }
  }

  cancel() {
    this.modalCtrl.dismiss();
  }

  send() {
    if (this.photos.length === 0) return;
    const result: AttachmentPreviewResult = {
      photos: [...this.photos],
      caption: this.caption.trim(),
    };
    this.modalCtrl.dismiss(result);
  }
}
