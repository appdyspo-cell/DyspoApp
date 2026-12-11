import { LIGHTBOX_MODAL } from '../lightbox-modal';
import { HelperComponent } from './helper.component';

/** Options communes à tous les pop-up d'aide (« ? ») : modalCtrl.create({ ...HELPER_MODAL, componentProps }) */
export const HELPER_MODAL = { ...LIGHTBOX_MODAL, component: HelperComponent };
