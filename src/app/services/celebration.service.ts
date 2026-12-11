import { ApplicationRef, createComponent, Injectable } from '@angular/core';
import {
  CELEBRATION_LEAVE_MS,
  CELEBRATION_SHOWN_MS,
  CelebrationComponent,
} from '../components/celebration/celebration.component';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Pop-up de réussite (fantôme + confettis), par-dessus toute l'app : il survit au changement de page */
@Injectable({
  providedIn: 'root',
})
export class CelebrationService {
  constructor(private appRef: ApplicationRef) {}

  /**
   * Affiche le pop-up environ 3,5 s puis le ferme tout seul.
   * @param onLeave appelé au début du zoom de sortie : on y change de page, qui
   *                apparaît en fondu derrière le pop-up qui s'efface
   */
  async show(title: string, text: string, onLeave?: () => unknown): Promise<void> {
    (document.activeElement as HTMLElement | null)?.blur(); // ferme le clavier
    const ref = createComponent(CelebrationComponent, {
      environmentInjector: this.appRef.injector,
    });
    ref.setInput('title', title);
    ref.setInput('text', text);
    this.appRef.attachView(ref.hostView);
    const host: HTMLElement = ref.location.nativeElement;
    document.body.appendChild(host);
    ref.changeDetectorRef.detectChanges();

    try {
      await wait(CELEBRATION_SHOWN_MS);
      host.classList.add('cel-out');
      await Promise.all([onLeave?.(), wait(CELEBRATION_LEAVE_MS)]);
    } finally {
      ref.destroy();
      host.remove();
    }
  }
}
