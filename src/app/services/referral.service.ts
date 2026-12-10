import { Injectable } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { AppUser } from '../models/models';

export interface ReferralTier {
  min: number;
  key: 'BRONZE' | 'SILVER' | 'GOLD';
  label: string;
}

export interface MyReferral {
  code: string;
  url: string;
  /** Filleuls validés */
  count: number;
  /** Filleuls inscrits, pas encore actifs */
  pending: number;
  referrals: { firstname: string; avatar: string; validated: boolean; since_ms: number }[];
  tiers: ReferralTier[];
}

export interface ReferralLookup {
  code: string;
  /** Prénom saisi sur la page d'invitation (recherche par email) */
  firstname: string;
  referrerFirstname: string;
  referrerAvatar: string;
}

/** Invitation reçue (lien dyspo://invite/<code> ou email reconnu), en attente de l'inscription */
export interface PendingReferral {
  code: string;
  firstname?: string;
  email?: string;
  makeFriends: boolean;
}

const PENDING_KEY = 'DYSPO_PENDING_REFERRAL';

export const REFERRAL_TIERS: ReferralTier[] = [
  { min: 1, key: 'BRONZE', label: 'Bronze' },
  { min: 3, key: 'SILVER', label: 'Argent' },
  { min: 10, key: 'GOLD', label: 'Or' },
];

/**
 * Parrainage : lien personnel, rattachement du filleul à l'inscription et
 * validation quand il devient actif. Tout ce qui compte passe par les fonctions
 * serveur du codebase « growth » (les champs referral_* sont protégés par les règles).
 */
@Injectable({
  providedIn: 'root',
})
export class ReferralService {
  private cache?: MyReferral;
  private validationAsked = false;

  constructor(private functions: Functions) {}

  async getMyReferral(refresh = false): Promise<MyReferral> {
    if (this.cache && !refresh) return this.cache;
    const res = await httpsCallable<unknown, MyReferral>(this.functions, 'getMyReferral')({});
    this.cache = res.data;
    return res.data;
  }

  async lookup(params: { code?: string; email?: string }): Promise<ReferralLookup | null> {
    try {
      const res = await httpsCallable<unknown, ReferralLookup | null>(this.functions, 'lookupReferral')(params);
      return res.data;
    } catch {
      return null;
    }
  }

  // ── Invitation en attente (avant / pendant l'inscription) ──────────────────

  async setPending(pending: PendingReferral) {
    await Preferences.set({ key: PENDING_KEY, value: JSON.stringify(pending) });
  }

  async getPending(): Promise<PendingReferral | null> {
    const { value } = await Preferences.get({ key: PENDING_KEY });
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  async clearPending() {
    await Preferences.remove({ key: PENDING_KEY });
  }

  /**
   * Rattache le compte connecté à son parrain si une invitation est en attente.
   * Le serveur refuse si le compte a plus de 7 jours ou a déjà un parrain.
   */
  async claimPending(): Promise<{ claimed: boolean; referrerFirstname?: string } | null> {
    const pending = await this.getPending();
    if (!pending?.code) return null;
    try {
      const res = await httpsCallable<unknown, { claimed: boolean; referrerFirstname?: string }>(
        this.functions,
        'claimReferral'
      )({ code: pending.code, makeFriends: pending.makeFriends !== false });
      await this.clearPending();
      return res.data;
    } catch {
      // Réseau : on réessaiera au prochain démarrage
      return null;
    }
  }

  /** Après connexion : invitation en attente, puis validation du parrainage si le filleul est devenu actif */
  async afterLogin(user: AppUser) {
    await this.claimPending();
    if (this.validationAsked || !user?.referred_by || user.referral_validated) return;
    this.validationAsked = true;
    try {
      await httpsCallable(this.functions, 'validateReferral')({});
    } catch {
      this.validationAsked = false;
    }
  }

  // ── Partage du lien ────────────────────────────────────────────────────────

  inviteText(url: string): string {
    return `Je t'invite sur Dyspo : on voit quand nos amis sont libres et on organise nos sorties en 2 minutes. Inscris-toi avec mon lien 👉 ${url}`;
  }

  /** Ouvre le partage du téléphone avec le lien personnel ; renvoie false si indisponible */
  async shareInvite(): Promise<boolean> {
    const me = await this.getMyReferral();
    const text = this.inviteText(me.url);
    try {
      const can = await Share.canShare();
      if (can.value) {
        // Le lien est dans le texte : sur iOS, « Copier » ne garde que le premier élément partagé
        await Share.share({ title: 'Rejoins-moi sur Dyspo', text, dialogTitle: 'Inviter des amis' });
        return true;
      }
    } catch (e: any) {
      // Partage annulé par l'utilisateur : rien à faire
      if (String(e?.message || e).toLowerCase().includes('cancel')) return true;
    }
    return false;
  }

  invalidate() {
    this.cache = undefined;
  }
}
