import { Injectable } from '@angular/core';

/** Signale la fin de l'écran de démarrage (fantôme qui tombe), pour enchaîner les animations d'accueil */
@Injectable({ providedIn: 'root' })
export class StartupService {
  private resolve!: () => void;
  readonly done = new Promise<void>((resolve) => (this.resolve = resolve));

  markDone() {
    this.resolve();
  }
}
