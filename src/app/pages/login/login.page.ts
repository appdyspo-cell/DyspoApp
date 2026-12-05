import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';

import { UtilsService } from 'src/app/services/utils.service';

import { TranslateService } from '@ngx-translate/core';

import { AuthService } from 'src/app/services/auth.service';
import { LoggerService } from 'src/app/services/logger.service';

@Component({
    selector: 'app-login',
    templateUrl: './login.page.html',
    styleUrls: ['./login.page.scss'],
    standalone: false
})
export class LoginPage implements OnInit {
  userInfo: any = { email: '', password: '' };

  langArr = [];
  lang = 'en';
  settings: any = {};
  disablePage = false;
  showBiometricLogin = true;

  constructor(
    private router: Router,
    private utils: UtilsService,
    public translate: TranslateService,
    private logger: LoggerService,
    private authService: AuthService
  ) {}

  ngOnInit() {}

  signup() {
    this.router.navigateByUrl('/register');
  }

  submitLoginForm() {
    if (this.userInfo.email && this.userInfo.password) {
      const email = this.userInfo.email.toLowerCase().trim();
      this.login(email, this.userInfo.password, false);
    } else {
      this.utils.showToastError('Veuillez entrer vos identifiants');
    }
  }

  async login(email: string, password: string, fromBiometric = false) {
    this.utils.showLoader();
    this.logger.logDebug('Login with ', email);

    try {
      const credentials = await this.authService.login(email, password);

      this.logger.logDebug('user logged');
      this.utils.hideLoader();
      this.logger.logDebug(credentials);
      return credentials;
    } catch (error: any) {
      this.utils.hideLoader();
      console.log('Error login', error);
      this.utils.showFirebaseError(error);
      return null;
    }
  }

  async forgotPassword() {
    const email = await this.utils.promptEmail({
      title: 'Mot de passe oublié',
      placeholder: 'Entrez votre email',
      value: this.userInfo.email?.trim() || '',
    });
    if (email) {
      this.authService
        .resetPw(email)
        .then(() => {
          // Firebase (protection contre l'énumération d'adresses) répond OK même
          // si aucun compte avec mot de passe n'existe : on ne peut pas affirmer
          // que l'email est parti.
          this.utils.showAlertSuccess(
            'Vérifiez vos emails',
            `Si un compte avec mot de passe existe pour ${email}, un email de réinitialisation vient d'être envoyé. ` +
              `Pensez à vérifier vos spams. ` +
              `Si vous vous connectez avec Google ou Apple, il n'y a pas de mot de passe : utilisez le bouton correspondant.`
          );
        })
        .catch((err: any) => {
          this.utils.showFirebaseError(err);
        });
    }
  }

  // async biometricLogin() {
  //   const result = await NativeBiometric.isAvailable();

  //   if (!result.isAvailable) return;

  //   const isFaceID = result.biometryType == BiometryType.FACE_ID;

  //   const verified = await NativeBiometric.verifyIdentity({
  //     reason: 'Empreinte digitale / Reconnaissance faciale',
  //     title: 'Authentification',
  //     negativeButtonText: 'Annuler',
  //   })
  //     .then(() => true)
  //     .catch(() => false);

  //   const credentials = await NativeBiometric.getCredentials({
  //     server: environment.BIOMETRIC_KEY,
  //   });
  //   if (credentials) {
  //     this.login(credentials.username, credentials.password, true);
  //   }
  // }
}
