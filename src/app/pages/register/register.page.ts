import { Component, OnInit } from '@angular/core';
import { NavController } from '@ionic/angular';
import { MaskitoElementPredicateAsync, MaskitoOptions } from '@maskito/core';
import { AppUser } from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { AuthService } from 'src/app/services/auth.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { ReferralLookup, ReferralService } from 'src/app/services/referral.service';

declare interface RegisterErrors {
  firstname: boolean;
  lastname: boolean;
  email: boolean;
  password: boolean;
  phoneNumber: boolean;
  cgu: boolean;
  custodyDays: boolean;
}

@Component({
    selector: 'app-register',
    templateUrl: './register.page.html',
    styleUrls: ['./register.page.scss'],
    standalone: false
})
export class RegisterPage implements OnInit {
  isTermsChecked = false;
  isPrivacyChecked = false;
  academies = '';
  zonePickerOpen = false;
  currentStep = 1;

  readonly weekDays = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  custodyDays: boolean[] = new Array(14).fill(false);
  isInternationalPhone = false;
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

  errors: { [key: string]: boolean } = {
    firstname: false,
    lastname: false,
    email: false,
    password: false,
    phoneNumber: false,
    cgu: false,
    custodyDays: false,
  };
  userInfo: AppUser;
  password = '';

  /** Parrain reconnu (lien d'invitation ou email saisi sur la page d'invitation) */
  referral: ReferralLookup | null = null;
  referralMakeFriends = true;
  private lookedUpEmail = '';

  constructor(
    private authSvc: AuthService,
    private utils: UtilsService,
    private navCtrl: NavController,
    private userSvc: UserService,
    private agendaSvc: AgendaService,
    private referralSvc: ReferralService
  ) {
    this.userInfo = this.userSvc.getEmptyUser();
    // La zone doit être choisie par l'utilisateur, pas présélectionnée
    this.userInfo.geo_zone = '';
    this.getAcademies();
  }

  async ngOnInit() {
    // Arrivée par un lien d'invitation : prénom, email et parrain déjà connus
    const pending = await this.referralSvc.getPending();
    if (!pending?.code) return;
    if (pending.firstname && !this.userInfo.firstname) this.userInfo.firstname = pending.firstname;
    if (pending.email && !this.userInfo.email) this.userInfo.email = pending.email;
    this.referralMakeFriends = pending.makeFriends !== false;
    const found = await this.referralSvc.lookup({ code: pending.code });
    if (found) this.referral = { ...found, firstname: pending.firstname || '' };
  }

  /**
   * Email saisi : s'il a été donné sur une page d'invitation, on retrouve le
   * parrain et le prénom (cas où l'app a été installée après le clic sur le lien).
   */
  async onEmailBlur() {
    const email = (this.userInfo.email || '').trim().toLowerCase();
    if (this.referral || !this.utils.validateEmail(email) || email === this.lookedUpEmail) return;
    this.lookedUpEmail = email;
    const found = await this.referralSvc.lookup({ email });
    if (!found) return;
    this.referral = found;
    if (!this.userInfo.firstname && found.firstname) this.userInfo.firstname = found.firstname;
    await this.saveReferralChoice();
  }

  async saveReferralChoice() {
    if (!this.referral) return;
    await this.referralSvc.setPending({
      code: this.referral.code,
      firstname: this.userInfo.firstname,
      email: this.userInfo.email,
      makeFriends: this.referralMakeFriends,
    });
  }

  // ── Zone géographique ────────────────────────────────────────────

  openZonePicker() {
    this.zonePickerOpen = !this.zonePickerOpen;
  }

  closeZonePicker() {
    this.zonePickerOpen = false;
  }

  selectZone(zone: string) {
    this.userInfo.geo_zone = zone;
    this.errors['geo_zone'] = false;
    this.zonePickerOpen = false;
    this.getAcademies();
  }

  getZoneLabel(zone: string): string {
    const map: { [key: string]: string } = {
      zone_A: 'Zone A',
      zone_B: 'Zone B',
      zone_C: 'Zone C',
    };
    return map[zone] ?? zone;
  }

  getAcademies() {
    switch (this.userInfo.geo_zone) {
      case 'zone_A':
        this.academies =
          'Besançon, Bordeaux, Clermont-Ferrand, Dijon, Grenoble, Limoges, Lyon et Poitiers.';
        break;
      case 'zone_B':
        this.academies =
          'Aix-Marseille, Amiens, Caen, Lille, Nancy-Metz, Nantes, Nice, Orléans-Tours, Reims, Rennes, Rouen et Strasbourg.';
        break;
      case 'zone_C':
        this.academies = 'Créteil, Montpellier, Paris, Toulouse et Versailles.';
        break;
      default:
        this.academies = '';
    }
  }

  // ── Validation & inscription ─────────────────────────────────────

  checkBeforeRegister() {
    if (this.userInfo?.lastname && this.userInfo?.lastname?.length < 3) {
      return;
    }

    this.errors['lastname'] =
      this.userInfo.lastname! === '' || this.userInfo.lastname!.length < 3;
    this.errors['firstname'] =
      this.userInfo.firstname! === '' || this.userInfo.firstname!.length < 3;
    this.errors['email'] = !this.utils.validateEmail(this.userInfo.email!);
    this.errors['password'] = this.password === '' || this.password.length < 6;
    this.errors['cgu'] = !this.isTermsChecked;
    this.errors['privacy'] = !this.isPrivacyChecked;
    this.errors['phoneNumber'] = !this.utils.validatePhone(
      this.userInfo!.phoneNumber
    );

    if (this.userInfo.with_kids) {
      this.errors['custodyDays'] = !this.custodyDays.includes(true);
    } else {
      this.errors['custodyDays'] = false;
    }

    let errorExists = false;
    for (const key in this.errors) {
      errorExists = errorExists || this.errors[key];
    }
    if (!errorExists) {
      console.log('will register user');
      this.register();
    }
  }

  toggleCustodyDay(index: number) {
    this.custodyDays[index] = !this.custodyDays[index];
  }

  toggleInternationalPhone() {
    this.isInternationalPhone = !this.isInternationalPhone;
    this.userInfo.phoneNumber = '';
    this.errors['phoneNumber'] = false;
  }

  nextStep() {
    if (this.currentStep === 1) {
      this.errors['lastname'] =
        !this.userInfo.lastname || this.userInfo.lastname.length < 3;
      this.errors['firstname'] =
        !this.userInfo.firstname || this.userInfo.firstname.length < 3;
      this.errors['email'] = !this.utils.validateEmail(this.userInfo.email!);
      this.errors['password'] = this.password === '' || this.password.length < 6;
      if (
        this.errors['lastname'] ||
        this.errors['firstname'] ||
        this.errors['email'] ||
        this.errors['password']
      ) {
        return;
      }
    } else if (this.currentStep === 2) {
      this.errors['phoneNumber'] = !this.utils.validatePhone(
        this.userInfo.phoneNumber
      );
      this.errors['geo_zone'] = !this.userInfo.geo_zone;
      if (this.errors['phoneNumber'] || this.errors['geo_zone']) {
        return;
      }
    }
    this.currentStep++;
  }

  prevStep() {
    if (this.currentStep > 1) {
      this.currentStep--;
    }
  }

  async register() {
    this.utils.showLoader();

    const hasPlus = (this.userInfo.phoneNumber ?? '').trim().startsWith('+');
    const chiffresTrouves = this.userInfo.phoneNumber?.match(/[0-9]/g);
    if (chiffresTrouves) {
      this.userInfo.phoneNumber = (hasPlus ? '+' : '') + chiffresTrouves.join('');
      if (this.userInfo.with_kids) {
        this.userInfo.custody_schedule = [...this.custodyDays];
      }
      if (this.referral) await this.saveReferralChoice();
      const credentials = await this.authSvc.register(this.userInfo, this.password);
      if (credentials) {
        // Rattachement au parrain (et amitié automatique si cochée)
        this.referralSvc.claimPending();
        if (this.userInfo.with_kids) {
          await this.agendaSvc.applyCustodySchedule(
            credentials.user.uid,
            this.custodyDays
          );
        } else {
          const allGreenDays = new Array(14).fill(false);
          await this.agendaSvc.applyCustodySchedule(
            credentials.user.uid,
            allGreenDays
          );
        }
      }
      this.utils.hideLoader();
    } else {
      this.utils.hideLoader();
      this.utils.showToastError('Téléphone invalide');
    }
  }

  gotoLegal() {
    this.navCtrl.navigateForward('/cgu');
  }

  gotoPrivacy() {
    this.navCtrl.navigateForward('/privacy');
  }
}
