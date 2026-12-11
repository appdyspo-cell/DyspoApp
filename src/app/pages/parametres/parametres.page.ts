import { ChangeDetectorRef, Component, OnInit, ViewChild } from '@angular/core';

import { Router } from '@angular/router';
import {
  AlertController,
  IonModal,
  ModalController,
  NavController,
} from '@ionic/angular';

import { Subscription } from 'rxjs';
import {
  AppSettings,
  AppUser,
  UserDyspoStatus,
  UserStatus,
} from 'src/app/models/models';
import { AuthService } from 'src/app/services/auth.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { environment } from 'src/environments/environment';
import { EmailComposer } from 'capacitor-email-composer';
import { LoggerService } from 'src/app/services/logger.service';

import { NotificationService } from 'src/app/services/notification.service';
import { Preferences } from '@capacitor/preferences';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ShowHelper } from 'src/app/models/models';
import { HelperComponent } from 'src/app/components/helper/helper.component';
import {
  RemoteConfig,
  fetchAndActivate,
  getValue,
} from '@angular/fire/remote-config';
import { ProfilePage } from '../profile/profile.page';
import { REFERRAL_TIERS, ReferralService } from 'src/app/services/referral.service';

@Component({
    selector: 'app-parametres',
    templateUrl: './parametres.page.html',
    styleUrls: ['./parametres.page.scss'],
    standalone: false
})
export class ParametresPage implements OnInit {
  @ViewChild(ProfilePage) profile?: ProfilePage;

  dyspoStatus = UserDyspoStatus;
  // Version réellement installée (App Store / Play Store), vide sur le web
  appVersion = '';
  checkingUpdate = false;

  presentingElement: any;

  ionRangeMin = 10;
  ionRangeMax = 1000;
  ionRangeStep = 10;

  clicked: boolean = false;
  rangeSingle = 10;
  rangeDualKnobs = { lower: 18, upper: 100 };
  click: any;
  pushMessage = false;
  pushNewMatch = false;
  pushNewsletter = false;
  emailNewMatch = false;
  incognito = false;
  email = '';
  saveFilters = true;
  subscribtionyouplus = false;
  credits = 0;
  userSubscription: Subscription | undefined;
  userFB: any;
  uid: string | undefined;
  settingsCollectionPath: string | undefined;
  settingsCollectionRef: any;
  afs: any;
  userInfo: any;

  appSettings: AppSettings | undefined = {
    receiveEmail: true,
    receiveNotification: true,
    friendInvitation: true,
    actualiteDyspo: true,
    eventInvitation: true,
    shareAgenda: true,
  };
  settingsBackup: AppSettings | undefined;
  avatar: string | undefined = '';

  emptyUser: AppUser = {
    email: '',
    uid: '',
    firstname: '',
    lastname: '',
    gender: 'M',
    phoneNumber: '',
    avatarPath: environment.DEFAULT_AVATAR,
    firstConnexion: true,
    last_connexion_ms: 0,
    status: UserStatus.ACTIVE,
    dyspoStatus: UserDyspoStatus.DYSPO,
    appSettings: {
      receiveEmail: false,
      receiveNotification: true,
      friendInvitation: true,
      actualiteDyspo: true,
      eventInvitation: true,
      shareAgenda: true,
    },
    tagline: '',
  };
  /** Palier de parrainage affiché sur le bloc Mes récompenses (ex. « Bronze · 2 filleuls ») */
  rewardsTierLabel = '';

  openRewards() {
    this.navCtrl.navigateForward('/rewards');
  }

  /** Lit le parrainage (mis en cache par le service) ; sans réseau, le badge reste masqué */
  private async loadRewardsTier() {
    try {
      const me = await this.referralSvc.getMyReferral();
      const count = me?.count ?? 0;
      const tier = [...REFERRAL_TIERS].reverse().find((t) => count >= t.min);
      this.rewardsTierLabel = tier
        ? `${tier.label} · ${count} filleul${count > 1 ? 's' : ''}`
        : '';
    } catch {
      this.rewardsTierLabel = '';
    }
  }

  constructor(
    public route: Router,
    public alertController: AlertController,
    private common: UtilsService,
    private navCtrl: NavController,
    private authSvc: AuthService,
    private userSvc: UserService,
    private logger: LoggerService,
    private notificationsSvc: NotificationService,
    private modalCtrl: ModalController,
    private utils: UtilsService,
    private cdr: ChangeDetectorRef,
    private remoteConfig: RemoteConfig,
    private referralSvc: ReferralService
  ) {}

  private async loadAppVersion() {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const info = await App.getInfo();
      this.appVersion = `${info.version} (${info.build})`;
      this.cdr.detectChanges();
    } catch (e) {
      this.logger.logDebug('App.getInfo indisponible', e);
    }
  }

  async ngOnInit() {
    this.presentingElement = document.querySelector('.ion-page');
    this.logger.logDebug('ngOnInit Parametres');

    this.loadInfos();
    this.loadAppVersion();

    if (this.userSvc.userInfo?.firstConnexion) {
      // Profil et paramètres sont sur la même page : les deux aides s'affichent l'une après l'autre
      for (const showHelper of [ShowHelper.PROFILE, ShowHelper.SETTINGS]) {
        const { value } = await Preferences.get({ key: this.userSvc.helperKey(showHelper) });
        if (value) continue;
        const modal = await this.modalCtrl.create({
          component: HelperComponent,
          componentProps: { showHelper },
        });
        await modal.present();
        await Preferences.set({ key: this.userSvc.helperKey(showHelper), value: 'SHOWN' });
        await modal.onDidDismiss();
      }
    }
  }

  ionViewWillEnter() {
    this.loadInfos();
    this.profile?.reload();
    this.loadRewardsTier();
  }

  ngOnDestroy() {
    this.logger.logDebug('ngOnDestroy Parametres');
  }

  loadInfos() {
    console.log('loadINFOS');
    this.userInfo = Object.assign({}, this.userSvc.userInfo);
    this.appSettings = this.userSvc.userInfo?.appSettings;
    // Suggestions du week-end : activées par défaut (absent = activé côté serveur)
    if (this.appSettings && this.appSettings.weekendSuggestion === undefined) {
      this.appSettings.weekendSuggestion = true;
    }
    this.avatar = this.userSvc.userInfo?.avatarPath;
    this.settingsBackup = this.appSettings
      ? JSON.parse(JSON.stringify(this.appSettings))
      : undefined;
  }

  /**
   * Compare la version installée à la dernière publiée, lue dans Remote Config :
   * {android|ios}_latest_version, ou à défaut {android|ios}_min_version.
   */
  async checkForUpdate() {
    if (this.checkingUpdate) return;
    this.checkingUpdate = true;
    const os = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
    try {
      const current = (await App.getInfo()).version;
      this.remoteConfig.settings = {
        minimumFetchIntervalMillis: 0, // demande explicite : toujours interroger le serveur
        fetchTimeoutMillis: 10000,
      };
      this.remoteConfig.defaultConfig = {
        [`${os}_latest_version`]: '0.0.0',
        [`${os}_min_version`]: '0.0.0',
        android_store_url: 'https://play.google.com/store/apps/details?id=com.liaisongraphique.dyspo',
        ios_store_url: 'https://apps.apple.com/app/dyspo/id6478592537',
      };
      await fetchAndActivate(this.remoteConfig);
      if (this.remoteConfig.lastFetchStatus !== 'success') throw new Error('fetch');

      const value = (key: string) => getValue(this.remoteConfig, `${os}_${key}`).asString();
      const latest = [value('latest_version'), value('min_version')].reduce((a, b) =>
        this.compareVersions(a, b) >= 0 ? a : b
      );

      if (this.compareVersions(current, latest) >= 0) {
        const alert = await this.alertController.create({
          header: 'Application à jour',
          message: `Vous avez la dernière version de Dyspo (${current}).`,
          buttons: ['OK'],
        });
        await alert.present();
      } else {
        const alert = await this.alertController.create({
          header: 'Mise à jour disponible',
          message: `La version ${latest} de Dyspo est disponible (vous avez la ${current}).`,
          buttons: [
            { text: 'Plus tard', role: 'cancel' },
            {
              text: 'Mettre à jour',
              handler: () => this.utils.openExternal(value('store_url')),
            },
          ],
        });
        await alert.present();
      }
    } catch (e) {
      this.logger.logDebug('checkForUpdate (paramètres)', e);
      this.utils.showToastError(
        'Impossible de vérifier les mises à jour. Vérifiez votre connexion internet.'
      );
    } finally {
      this.checkingUpdate = false;
      this.cdr.detectChanges();
    }
  }

  private compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  goBack() {
    this.navCtrl.pop();
  }

  ionViewWillLeave() {
    if (
      JSON.stringify(this.appSettings) !== JSON.stringify(this.settingsBackup)
    ) {
      if (this.userSvc.userInfo?.uid) {
        // Uniquement les réglages : le profil est enregistré par son propre bouton
        this.userSvc.updateUser({
          uid: this.userSvc.userInfo.uid,
          appSettings: this.appSettings,
        } as AppUser);
      }
    }
  }

  isPreviewingWeekend = false;

  /** Calcule la suggestion du week-end et l'envoie sur ce téléphone */
  async previewWeekendSuggestion() {
    this.isPreviewingWeekend = true;
    try {
      const res = await this.notificationsSvc.previewWeekendSuggestion();
      if (res.sent) {
        this.utils.showToastSuccess('Notification envoyée sur ce téléphone');
      } else {
        this.utils.showAlert(
          res.title ? `${res.title} — ${res.reason}` : res.reason || "Rien à proposer ce week-end"
        );
      }
    } catch (err) {
      this.logger.logDebug('previewWeekendSuggestion a échoué', err);
      this.utils.showToastError('Impossible de calculer la suggestion, réessayez plus tard');
    } finally {
      this.isPreviewingWeekend = false;
      this.cdr.detectChanges();
    }
  }

  goToPage(page: string) {
    this.route.navigate([page]);
  }

  gotoFunctions() {}

  logout() {
    this.saveFilters = false;
    this.notificationsSvc.deleteToken(this.userSvc.userInfo!.uid);
    this.authSvc.logout();
  }

  async deleteAccount() {
    this.logger.logDebug('del');
    this.saveFilters = false;
    const alert = await this.alertController.create({
      cssClass: 'delete-account-alert',
      header: 'Vous voulez vraiment quitter la communauté Dyspo!?',
      buttons: [
        {
          text: 'NON',
          role: 'cancel',
          cssClass: 'secondary',
          handler: () => {},
        },
        {
          text: 'OUI',
          // Pas d'await : la fenêtre se ferme tout de suite, la roue d'attente prend le relais
          handler: () => {
            this.confirmDeleteAccount();
          },
        },
      ],
    });

    await alert.present();
  }

  private async confirmDeleteAccount() {
    this.utils.showLoader();
    const ok = await this.authSvc.removeAccount();
    this.utils.hideLoader();
    if (ok) {
      this.utils.showToastSuccess('Ton compte a été supprimé');
    } else {
      this.utils.showToastError(
        "La suppression n'a pas abouti. Vérifie ta connexion et réessaie."
      );
    }
  }

  async openMail() {
    const canOpen = await EmailComposer.hasAccount();
    if (canOpen.hasAccount) {
      await EmailComposer.open({ to: [environment.dyspo_email] });
    } else {
      this.utils.showToastError(
        'Vous devez configurer une messagerie sur cet appareil'
      );
    }
  }

  openCGU() {
    this.navCtrl.navigateForward('/cgu');
  }

  openPrivacy() {
    this.navCtrl.navigateForward('/privacy');
  }

  async openTutorial() {
    await this.utils.openUrl('https://www.dyspo.app/tutoriels-dutilisation/');
  }

  openBlockedUsers() {
    //this.logger.logDebug('Open');
    this.navCtrl.navigateForward('banned-users');
  }
}
