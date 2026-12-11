import { Animation, createAnimation, ModalOptions } from '@ionic/angular';

const reducedMotion = () =>
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const parts = (baseEl: HTMLElement) => ({
  wrapper: baseEl.shadowRoot!.querySelector('.modal-wrapper')!,
  card: baseEl.querySelector('.lightbox-card'),
});

/** Fond assombri en fondu, carte qui arrive en zoom avec un petit rebond */
const lightboxEnter = (baseEl: HTMLElement): Animation => {
  const { wrapper, card } = parts(baseEl);
  const root = createAnimation()
    .duration(650)
    .addAnimation(
      createAnimation()
        .addElement(wrapper)
        .duration(300)
        .easing('ease-out')
        // Pas de glissement vertical : annule celui d'Ionic
        .fromTo('transform', 'translateY(0)', 'translateY(0)')
        .fromTo('opacity', '0', '1')
    );
  if (card && !reducedMotion()) {
    root.addAnimation(
      createAnimation()
        .addElement(card)
        // Un seul dépassement, sur une courbe continue : rebond sans à-coups
        .easing('cubic-bezier(0.34, 1.7, 0.5, 1)')
        .fromTo('transform', 'scale(0.8)', 'scale(1)')
    );
  }
  return root;
};

const lightboxLeave = (baseEl: HTMLElement): Animation => {
  const { wrapper, card } = parts(baseEl);
  const root = createAnimation()
    .duration(200)
    .easing('ease-in')
    .addAnimation(
      createAnimation()
        .addElement(wrapper)
        .fromTo('transform', 'translateY(0)', 'translateY(0)')
        .fromTo('opacity', '1', '0')
    );
  if (card && !reducedMotion()) {
    root.addAnimation(
      createAnimation().addElement(card).fromTo('transform', 'scale(1)', 'scale(0.9)')
    );
  }
  return root;
};

/**
 * Options de modale « lightbox » : plein écran transparent, fond en fondu et carte avec rebond.
 * Le composant fournit le fond sombre et met la classe `lightbox-card` sur sa carte.
 */
export const LIGHTBOX_MODAL: Pick<
  ModalOptions,
  'cssClass' | 'showBackdrop' | 'enterAnimation' | 'leaveAnimation'
> = {
  cssClass: 'lightbox-modal',
  showBackdrop: false,
  enterAnimation: lightboxEnter,
  leaveAnimation: lightboxLeave,
};
