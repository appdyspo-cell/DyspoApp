import {
  Animation,
  createAnimation,
  iosTransitionAnimation,
  mdTransitionAnimation,
} from '@ionic/angular';

/**
 * Changement de page avec le zoom de fin d'intro (startup-zoom-out, app.component.scss) :
 * la page quittée grossit en s'effaçant et découvre la suivante.
 * Usage : navCtrl.navigateForward(url, { animation: zoomTransition })
 */
export const zoomTransition = (baseEl: HTMLElement, opts: any): Animation => {
  // Ionic rejoue la même animation au retour : on lui rend son retour habituel
  if (opts.direction === 'back') {
    const ios = document.documentElement.getAttribute('mode') === 'ios';
    return (ios ? iosTransitionAnimation : mdTransitionAnimation)(baseEl, opts) as Animation;
  }

  const { enteringEl, leavingEl } = opts as { enteringEl: HTMLElement; leavingEl?: HTMLElement };
  const zoomed = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'scale(1)' : 'scale(1.5)';
  const root = createAnimation()
    .duration(600)
    .easing('cubic-bezier(0.6, 0, 0.4, 1)')
    .addAnimation(createAnimation().addElement(enteringEl).beforeRemoveClass('ion-page-invisible'));
  if (leavingEl) {
    root.addAnimation(
      createAnimation()
        .addElement(leavingEl)
        .beforeStyles({ 'z-index': '102' }) // au-dessus de la page qui arrive
        .fromTo('transform', 'scale(1)', zoomed)
        .fromTo('opacity', '1', '0')
        .afterClearStyles(['z-index', 'transform', 'opacity'])
    );
  }
  return root;
};
