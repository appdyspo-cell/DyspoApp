import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { ActionSheetController, ModalController } from '@ionic/angular';
import { ChoiceOption, chooseInModal } from 'src/app/components/choice-modal/choice-modal.component';
import { AppUser, UserDyspoStatus } from 'src/app/models/models';
import { AuthService } from 'src/app/services/auth.service';
import { AgendaService } from 'src/app/services/agenda.service';
import { environment } from 'src/environments/environment';

import { Router } from '@angular/router';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import {
  Auth,
  User,
  authState,
  getAuth,
  updateEmail,
  user,
} from '@angular/fire/auth';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import {
  Storage,
  StringFormat,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  uploadString,
} from '@angular/fire/storage';
import { LoggerService } from 'src/app/services/logger.service';
import { Subscription } from 'rxjs';
import { MediaService } from 'src/app/services/media.service';
import { NotificationService } from 'src/app/services/notification.service';
import { MaskitoElementPredicateAsync, MaskitoOptions } from '@maskito/core';

// Section « Mon Profil » intégrée à la page Paramètres (<app-profile>), sans route propre
@Component({
    selector: 'app-profile',
    templateUrl: './profile.page.html',
    styleUrls: ['./profile.page.scss'],
    standalone: false
})
export class ProfilePage implements OnInit {
  originalEmail: string | undefined;
  academies = '';
  user!: AppUser;
  avatarPath = '';
  avatarChangedURL = '';
  defaultAvatar = environment.DEFAULT_AVATAR;
  userSubscription: Subscription | undefined;
  readonly weekDays = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  custodyDays: boolean[] = new Array(14).fill(false);
  isSavingSchedule = false;
  pendingAvatarPreview: string | undefined;
  /** Formulaire d'informations ouvert (bouton « Modifier ») */
  editing = false;
  isSavingKids = false;
  /** Statut dyspo du jour, affiché sous l'email */
  todayStatus?: UserDyspoStatus;
  private dysposSubscription?: Subscription;
  private avatarConfirmResolver?: (confirmed: boolean) => void;

  // Valeurs de référence pour ne recalculer le calendrier que si le planning change
  private originalWithKids = false;
  private originalCustodyDays: boolean[] = new Array(14).fill(false);
  private custodySettingsLoaded = false;
  // Dernières données reçues, pour reconnaître les champs en cours de saisie
  private loadedUser?: AppUser;

  readonly maskPredicate: MaskitoElementPredicateAsync = async (el) =>
    (el as HTMLIonInputElement).getInputElement();
  readonly phoneMask: MaskitoOptions = {
    mask: [
      /\d/,
      /\d/,
      ' ',
      /\d/,
      /\d/,
      ' ',
      /\d/,
      /\d/,
      ' ',
      /\d/,
      /\d/,
      ' ',
      /\d/,
      /\d/,
    ],
  };

  constructor(
    private modalCtrl: ModalController,
    public actionSheetController: ActionSheetController,
    public storage: Storage,
    private authSvc: AuthService,
    private agendaSvc: AgendaService,
    public router: Router,
    public userSvc: UserService,
    private utils: UtilsService,
    private logger: LoggerService,
    private mediaSvc: MediaService,
    private notificationsSvc: NotificationService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.user = this.userSvc.getEmptyUser();
    this.userSubscription = this.userSvc.appUserInfoObs$.subscribe((user) =>
      this.loadUser(user)
    );
    this.dysposSubscription = this.agendaSvc.agendaDyspos$.subscribe((dyspos) => {
      const now = new Date();
      const today = dyspos.items.find(
        (it) => it.day === now.getDate() && it.month === now.getMonth() && it.year === now.getFullYear()
      );
      this.todayStatus = today?.userDyspo;
    });
  }

  get todayStatusLabel(): string {
    switch (this.todayStatus) {
      case UserDyspoStatus.DYSPO: return "Dyspo aujourd'hui";
      case UserDyspoStatus.DYSPOWITHKIDS: return 'Dyspo avec les enfants';
      case UserDyspoStatus.NODYSPO: return "Pas dyspo aujourd'hui";
      default: return '';
    }
  }

  get zoneLabel(): string {
    const zone = this.user?.geo_zone;
    return zone ? 'Zone ' + zone.replace('zone_', '') : '';
  }

  /**
   * Interrupteur « J'ai des enfants » : enregistré tout de suite.
   * En le coupant, le calendrier repasse en dyspo sans enfants (comme l'ancien bouton Sauvegarder).
   */
  async onWithKidsChange() {
    const withKids = !!this.user.with_kids;
    const uid = this.user.uid!;
    this.isSavingKids = true;
    try {
      await this.userSvc.updateUser({ uid, with_kids: withKids } as AppUser);
      if (!withKids && this.originalWithKids) {
        const noCustody = new Array(14).fill(false);
        await this.agendaSvc.applyCustodySchedule(uid, noCustody);
        this.originalCustodyDays = noCustody;
        this.utils.showToastSuccess('Calendrier mis à jour sans les jours de garde');
      }
      this.originalWithKids = withKids;
    } catch (err: any) {
      this.user.with_kids = !withKids;
      this.utils.showToastError(err);
    } finally {
      this.isSavingKids = false;
    }
  }

  /** Appelé à chaque entrée sur la page Paramètres : repart des données enregistrées. */
  reload() {
    if (!this.userSvc.userInfo) return;
    this.custodySettingsLoaded = false;
    this.loadedUser = undefined;
    this.loadUser(this.userSvc.userInfo);
  }

  private loadUser(user: AppUser) {
    // Copie : une saisie non sauvegardée ne doit pas modifier les données partagées
    const { firstname, lastname, email, phoneNumber, geo_zone } = this.user;
    const draft: Partial<AppUser> = { firstname, lastname, email, phoneNumber, geo_zone };
    const loaded = this.loadedUser;
    this.user = { ...user };
    // Une mise à jour Firestore pendant la visite ne doit pas effacer la saisie en cours
    if (loaded?.uid === user.uid) {
      for (const key of Object.keys(draft) as (keyof AppUser)[]) {
        if (draft[key] !== loaded[key]) Object.assign(this.user, { [key]: draft[key] });
      }
    }
    this.loadedUser = { ...user };
    this.getAcademies();
    this.originalEmail = user.email;
    // Semaine 1 affichée = semaine actuelle (le planning stocké suit le cycle d'origine)
    const currentPattern = user.custody_schedule?.length === 14
      ? this.agendaSvc.custodyPatternForCurrentWeek(user.custody_schedule, user.dyspo_ref_monday_ms)
      : undefined;
    if (currentPattern) {
      this.custodyDays = currentPattern;
    }
    // Mémoriser le planning initial une seule fois par visite, pour détecter
    // si le planning change réellement lors de la sauvegarde.
    if (!this.custodySettingsLoaded) {
      this.custodyDays = currentPattern ?? new Array(14).fill(false);
      this.originalWithKids = user.with_kids ?? false;
      this.originalCustodyDays = [...this.custodyDays];
      this.custodySettingsLoaded = true;
    }
  }

  ngOnDestroy() {
    if (this.userSubscription) this.userSubscription.unsubscribe();
    this.dysposSubscription?.unsubscribe();
  }

  async resetPw() {
    // L'utilisateur est déjà connecté : on utilise son email directement
    // pour éviter les fautes de frappe et lui indiquer clairement où chercher.
    const email = this.user.email || this.userSvc.userInfo?.email;
    if (!email) {
      this.utils.showToastError('Email introuvable. Veuillez contacter le support.');
      return;
    }
    try {
      await this.authSvc.resetPw(email);
      this.utils.showToastSuccess(
        `Email envoyé à ${email} — vérifie aussi tes spams`
      );
    } catch (err: any) {
      this.utils.showFirebaseError(err);
    }
  }

  toggleCustodyDay(index: number) {
    this.custodyDays[index] = !this.custodyDays[index];
  }

  /** Bouton « Appliquer au calendrier » : n'enregistre que le planning de garde. */
  async saveCustodySchedule() {
    this.isSavingSchedule = true;
    const custodyDays = [...this.custodyDays];
    const uid = this.user.uid;
    try {
      await this.userSvc.updateUser({ uid, with_kids: true } as AppUser);
      await this.agendaSvc.applyCustodySchedule(uid!, custodyDays);
      this.originalWithKids = true;
      this.originalCustodyDays = custodyDays;
      this.utils.showToastSuccess('Planning de garde appliqué au calendrier !');
    } finally {
      this.isSavingSchedule = false;
    }
  }

  async save() {
    this.logger.logDebug('save');
    const userFirstName = this.user.firstname || '';
    const userLasttName = this.user.lastname || '';
    if (userFirstName.length < 2 || userLasttName.length < 2) {
      this.utils.showToastError('Nom et prénom sont requis');
      return;
    }
    if (this.user.phoneNumber !== '') {
      if (!this.utils.validatePhone(this.user.phoneNumber)) {
        this.utils.showToastError(`Le téléphone est incorrect`);
        return;
      }

      let chiffresTrouves = this.user.phoneNumber?.match(/[0-9]/g);
      if (chiffresTrouves) {
        let chaineChiffres = chiffresTrouves.join('');
        this.user.phoneNumber = chaineChiffres;
      } else {
        this.utils.showToastError(`Le téléphone est incorrect`);
        return;
      }
    }

    //Changement de nom, prenom, avatar ? Si oui, on doit mettre a jour les chatrooms
    if (
      this.avatarChangedURL !== '' ||
      this.user.firstname !== this.userSvc.userInfo!.firstname ||
      this.user.lastname !== this.userSvc.userInfo!.lastname
    ) {
      const payload: any = {
        friendUsername:
          this.user.firstname + ' ' + this.user!.lastname!.toUpperCase(),
      };
      if (this.avatarChangedURL !== '') {
        payload.friendAvatar = this.avatarChangedURL;
      }
      //Update dependency wher user data hardcoded
      //this.chatroomSvc.updateChatroomsUserData(payload);
    }

    //Changement de mail?

    console.log('Update email');
    if (this.user.email !== this.originalEmail) {
      if (!this.utils.validateEmail(this.user.email!)) {
        this.utils.showToastError("L'email n'est pas correct");
      } else {
        const auth = getAuth();
        const firebaseUser = auth.currentUser;
        const newEmail = this.user!.email!.trim();
        console.log('Update email');
        if (firebaseUser) {
          updateEmail(firebaseUser, newEmail)
            .then(async (res) => {
              this.userSvc
                .updateUser(Object.assign({}, this.user))
                .then(() => {
                  this.utils.showToastSuccess(
                    'Les données ont été sauvegardées'
                  );
                })
                .catch((err) => {
                  this.user.email = this.originalEmail;
                  this.utils.showToastError(err);
                });
            })
            .catch((err: any) => {
              this.user.email = this.originalEmail;
              this.utils.showFirebaseError(err);
            });
        }
      }
    } else {
      // custody_schedule n'est pas écrit ici : applyCustodySchedule() l'enregistre avec
      // le bon point de départ du cycle, uniquement quand le planning change.
      try {
        await this.utils.showLoader();
        // À lire avant updateUser : l'écriture recharge le profil et remet l'ancien planning
        const uid = this.user.uid!;
        const withKids = this.user.with_kids ?? false;
        const selectedDays = [...this.custodyDays];
        await this.userSvc.updateUser(Object.assign({}, this.user));

        // Recalculer le calendrier dyspo UNIQUEMENT si le planning a changé :
        // - basculement avec_enfants ON/OFF, OU
        // - même bascule ON mais jours de garde modifiés
        // Évite 365 écritures Firestore inutiles qui font disparaître
        // temporairement les événements du vue agenda.
        const withKidsChanged = withKids !== this.originalWithKids;
        const custodyDaysChanged = withKids &&
          selectedDays.some((v, i) => v !== this.originalCustodyDays[i]);

        if (withKidsChanged || custodyDaysChanged) {
          const custodyDays = withKids
            ? selectedDays        // Avec enfants → alternance garde/libre
            : new Array(14).fill(false);   // Sans enfants → tout vert (DYSPO)
          await this.agendaSvc.applyCustodySchedule(uid, custodyDays);
          // Mettre à jour les références pour la prochaine sauvegarde
          this.originalWithKids = withKids;
          this.originalCustodyDays = [...custodyDays];
        }

        this.utils.showToastSuccess('Les données ont été sauvegardées');
      } catch (err: any) {
        this.utils.showToastError(err);
      } finally {
        this.utils.hideLoader();
      }
    }
  }

  async changeAvatar() {
    const user_id = this.user.uid;
    const filename = 'avatar_' + user_id + '.jpg';
    const { filepath } = await this.mediaSvc.takePhoto({
      firebasePath: environment.firebase_avatar_storage_path,
      filename,
      source: CameraSource.Photos,
      allowEditing: false,
      confirmBeforeUpload: (previewDataUrl) =>
        this.confirmAvatarPreview(previewDataUrl),
    });

    if (filepath) {
      this.user.avatarPath = filepath;
      this.userSvc.updateUser(Object.assign({}, this.user));
      this.avatarPath = filepath;
    }
  }

  private confirmAvatarPreview(previewDataUrl: string): Promise<boolean> {
    this.pendingAvatarPreview = previewDataUrl;
    // Capacitor peut résoudre la promesse Camera hors de la zone Angular :
    // on force la détection de changement pour que *ngIf s'active immédiatement.
    this.cdr.detectChanges();
    return new Promise<boolean>((resolve) => {
      this.avatarConfirmResolver = resolve;
    });
  }

  validateAvatarPreview() {
    this.pendingAvatarPreview = undefined;
    this.avatarConfirmResolver?.(true);
  }

  cancelAvatarPreview() {
    this.pendingAvatarPreview = undefined;
    this.avatarConfirmResolver?.(false);
  }

  logout() {
    this.notificationsSvc.deleteToken(this.userSvc.userInfo!.uid);
    this.authSvc.logout();
  }

  private readonly zoneOptions: ChoiceOption<string>[] = [
    {
      value: 'zone_A',
      label: 'Zone A',
      hint: 'Besançon, Bordeaux, Clermont-Ferrand, Dijon, Grenoble, Limoges, Lyon et Poitiers.',
    },
    {
      value: 'zone_B',
      label: 'Zone B',
      hint: 'Aix-Marseille, Amiens, Caen, Lille, Nancy-Metz, Nantes, Nice, Orléans-Tours, Reims, Rennes, Rouen et Strasbourg.',
    },
    {
      value: 'zone_C',
      label: 'Zone C',
      hint: 'Créteil, Montpellier, Paris, Toulouse et Versailles.',
    },
  ];

  get zoneChoiceLabel(): string {
    return this.zoneOptions.find((o) => o.value === this.user?.geo_zone)?.label ?? 'Sélectionnez une zone';
  }

  async chooseZone() {
    const value = await chooseInModal(this.modalCtrl, {
      title: 'Zone scolaire',
      icon: 'school-outline',
      options: this.zoneOptions,
      value: this.user.geo_zone,
    });
    if (value === undefined) return;
    this.user.geo_zone = value;
    this.getAcademies();
  }

  getAcademies() {
    this.academies = this.zoneOptions.find((o) => o.value === this.user?.geo_zone)?.hint ?? '';
  }
}
