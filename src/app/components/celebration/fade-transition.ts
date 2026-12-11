import { Animation, createAnimation } from '@ionic/angular';
import { CELEBRATION_LEAVE_MS } from './celebration.component';

/**
 * Transition Ionic « retour » : la page quittée, posée au-dessus, s'efface en fondu
 * et laisse apparaître la nouvelle, pendant le zoom de sortie du pop-up.
 */
export const fadeBackTransition = (_: HTMLElement, opts: any): Animation => {
  const root = createAnimation()
    .duration(CELEBRATION_LEAVE_MS)
    .easing('ease-in-out')
    .addAnimation(
      createAnimation().addElement(opts.enteringEl).beforeRemoveClass('ion-page-invisible')
    );
  if (opts.leavingEl) {
    root.addAnimation(
      createAnimation().addElement(opts.leavingEl).fromTo('opacity', '1', '0')
    );
  }
  return root;
};
