import { Injectable } from '@angular/core';
import {
  Auth,
  UserCredential,
  createUserWithEmailAndPassword,
  FacebookAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
} from '@angular/fire/auth';
import { Firestore, doc, setDoc } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { UtilsService } from './utils.service';
import { AppUser } from '../models/models';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  constructor(
    private afAuth: Auth,
    private firestore: Firestore,
    private utils: UtilsService,
    private functions: Functions
  ) {}

  login(email: string, password: string): Promise<UserCredential> {
    return signInWithEmailAndPassword(this.afAuth, email, password);
  }

  async register(
    userInfo: AppUser,
    password: string
  ): Promise<UserCredential | null> {
    try {
      const credentials = await createUserWithEmailAndPassword(
        this.afAuth,
        userInfo.email!,
        password
      );
      const ref = doc(this.firestore, `users/${credentials.user.uid}`);
      userInfo.uid = credentials.user.uid;
      await setDoc(ref, userInfo); // BC-01: await ajouté — profil garanti avant navigation
      return credentials;
    } catch (e) {
      this.utils.log(e);
      this.utils.showFirebaseError(e);
      return null;
    }
  }

  async logout() {
    // Déconnecte aussi le SDK natif (Google/Apple/Facebook), sinon le prochain
    // signInWithGoogle() ré-utilise silencieusement le compte précédent.
    try {
      await FirebaseAuthentication.signOut();
    } catch (e) {
      this.utils.log(e);
    }
    return signOut(this.afAuth);
  }

  async signInWithGoogle(): Promise<UserCredential | null> {
    try {
      const result = await FirebaseAuthentication.signInWithGoogle();
      if (!result.credential?.idToken) return null;
      const credential = GoogleAuthProvider.credential(
        result.credential.idToken,
        result.credential.accessToken
      );
      return await signInWithCredential(this.afAuth, credential);
    } catch (e) {
      this.utils.log(e);
      this.utils.showFirebaseError(e);
      return null;
    }
  }

  async signInWithApple(): Promise<UserCredential | null> {
    try {
      const result = await FirebaseAuthentication.signInWithApple();
      if (!result.credential?.idToken) return null;
      const provider = new OAuthProvider('apple.com');
      const credential = provider.credential({
        idToken: result.credential.idToken,
        rawNonce: result.credential.nonce,
      });
      return await signInWithCredential(this.afAuth, credential);
    } catch (e) {
      this.utils.log(e);
      this.utils.showFirebaseError(e);
      return null;
    }
  }

  async signInWithFacebook(): Promise<UserCredential | null> {
    try {
      const result = await FirebaseAuthentication.signInWithFacebook();
      if (!result.credential?.accessToken) return null;
      const credential = FacebookAuthProvider.credential(
        result.credential.accessToken
      );
      return await signInWithCredential(this.afAuth, credential);
    } catch (e) {
      this.utils.log(e);
      this.utils.showFirebaseError(e);
      return null;
    }
  }

  resetPw(email: string): Promise<void> {
    // SDK web @angular/fire avec actionCodeSettings explicites :
    // - handleCodeInApp: false → lien standard /__/auth/action?mode=resetPassword
    //   (évite les Firebase Dynamic Links dépréciés qui génèrent mode=action invalide)
    // - url : continue URL affichée après reset, doit être dans les domaines autorisés Firebase
    return sendPasswordResetEmail(this.afAuth, email, {
      url: `https://${environment.firebaseConfig.authDomain}`,
      handleCodeInApp: false,
    });
  }

  /**
   * Suppression complète du compte, faite par la fonction serveur deleteMyAccount
   * (événements, amitiés, dyspos, photo, puis compte de connexion), puis déconnexion.
   * Renvoie false si la suppression a échoué : le compte est alors intact.
   */
  async removeAccount(): Promise<boolean> {
    if (!this.afAuth.currentUser) {
      this.utils.log('Aucun utilisateur connecté');
      return false;
    }
    try {
      await httpsCallable(this.functions, 'deleteMyAccount', { timeout: 300000 })();
    } catch (error: any) {
      this.utils.log('Erreur lors de la suppression :', error);
      return false;
    }
    await this.logout().catch((e) => this.utils.log(e));
    return true;
  }
}
