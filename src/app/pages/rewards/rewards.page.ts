import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AgendaEvent } from 'src/app/models/models';
import { AgendaService } from 'src/app/services/agenda.service';
import { MyReferral, REFERRAL_TIERS, ReferralService, ReferralTier } from 'src/app/services/referral.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';

interface TierView extends ReferralTier {
  icon: string;
  reward: string;
  soon: boolean;
}

interface BadgeView {
  icon: string;
  label: string;
  unlocked: boolean;
  tone: 'kids' | 'dyspo' | 'free' | 'brand' | 'nodyspo';
}

/**
 * « Mes récompenses » : parrainage (lien personnel, paliers, filleuls)
 * et badges d'organisateur calculés à partir des événements.
 */
@Component({
  selector: 'app-rewards',
  templateUrl: './rewards.page.html',
  styleUrls: ['./rewards.page.scss'],
  standalone: false,
})
export class RewardsPage implements OnInit, OnDestroy {
  loading = true;
  error = false;
  me?: MyReferral;

  tiers: TierView[] = REFERRAL_TIERS.map((t) => ({
    ...t,
    icon: t.key === 'BRONZE' ? 'medal-outline' : t.key === 'SILVER' ? 'color-palette-outline' : 'gift-outline',
    reward:
      t.key === 'BRONZE'
        ? 'Badge Ambassadeur sur ton profil'
        : t.key === 'SILVER'
          ? "Couleurs et icône d'app bonus"
          : 'Tirage au sort du mois (ciné, resto…)',
    soon: t.key !== 'BRONZE',
  }));

  organized = 0;
  gathered = 0;
  badges: BadgeView[] = [];

  private eventsSub?: Subscription;

  constructor(
    private referralSvc: ReferralService,
    private agendaSvc: AgendaService,
    private userSvc: UserService,
    private utils: UtilsService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.load();
    this.eventsSub = this.agendaSvc.agendaEvents$.subscribe((events) => {
      this.computeOrganizerStats(events);
      this.cdr.detectChanges();
    });
  }

  ngOnDestroy() {
    this.eventsSub?.unsubscribe();
  }

  async load(refresh = false) {
    this.error = false;
    try {
      this.me = await this.referralSvc.getMyReferral(refresh);
    } catch {
      this.error = true;
    }
    this.loading = false;
    this.computeBadges();
    this.cdr.detectChanges();
  }

  async doRefresh(ev: any) {
    await this.load(true);
    ev?.target?.complete();
  }

  get count(): number {
    return this.me?.count ?? 0;
  }

  get nextTier(): ReferralTier | undefined {
    return REFERRAL_TIERS.find((t) => t.min > this.count);
  }

  get currentTier(): ReferralTier | undefined {
    return [...REFERRAL_TIERS].reverse().find((t) => this.count >= t.min);
  }

  /** Progression vers le palier suivant (100 % une fois le palier Or atteint) */
  get progress(): number {
    const next = this.nextTier;
    if (!next) return 100;
    const prev = [...REFERRAL_TIERS].reverse().find((t) => t.min <= this.count)?.min ?? 0;
    return Math.round(((this.count - prev) / (next.min - prev)) * 100);
  }

  get progressLabel(): string {
    const next = this.nextTier;
    if (!next) return 'Palier Or atteint, bravo !';
    const left = next.min - this.count;
    return `Encore ${left} ami${left > 1 ? 's' : ''} pour le palier ${next.label}`;
  }

  get validatedReferrals() {
    return (this.me?.referrals || []).filter((r) => r.validated);
  }

  get pendingReferrals() {
    return (this.me?.referrals || []).filter((r) => !r.validated);
  }

  async share() {
    const ok = await this.referralSvc.shareInvite().catch(() => false);
    if (!ok) await this.copy();
  }

  async copy() {
    if (!this.me) return;
    try {
      // Pas de plugin natif : le presse-papiers du WebView suffit (contexte sécurisé)
      await navigator.clipboard.writeText(this.referralSvc.inviteText(this.me.url));
      this.utils.showToastSuccess('Lien copié');
    } catch {
      this.utils.showToastError('Copie impossible, utilisez « Inviter des amis »');
    }
  }

  private computeOrganizerStats(events: AgendaEvent[]) {
    const uid = this.userSvc.userInfo?.uid;
    const mine = (events || []).filter((e) => e.admin_uid === uid && e.is_multi);
    this.organized = mine.length;
    const people = new Set<string>();
    let biggest = 0;
    mine.forEach((e) => {
      (e.members_uid || []).forEach((m) => m !== uid && people.add(m));
      biggest = Math.max(biggest, (e.members_uid || []).length);
    });
    this.gathered = people.size;
    this.biggestEvent = biggest;
    this.computeBadges();
  }

  private biggestEvent = 0;

  private computeBadges() {
    this.badges = [
      { icon: 'sparkles-outline', label: 'Première sortie', unlocked: this.organized >= 1, tone: 'free' },
      { icon: 'calendar-outline', label: '5 événements', unlocked: this.organized >= 5, tone: 'kids' },
      { icon: 'people-outline', label: '10 personnes', unlocked: this.biggestEvent >= 10, tone: 'dyspo' },
      { icon: 'trophy-outline', label: '25 événements', unlocked: this.organized >= 25, tone: 'free' },
      { icon: 'medal-outline', label: 'Ambassadeur', unlocked: this.count >= 1, tone: 'brand' },
      { icon: 'color-palette-outline', label: 'Ambassadeur argent', unlocked: this.count >= 3, tone: 'kids' },
      { icon: 'diamond-outline', label: 'Ambassadeur or', unlocked: this.count >= 10, tone: 'nodyspo' },
      { icon: 'heart-outline', label: '20 amis réunis', unlocked: this.gathered >= 20, tone: 'dyspo' },
    ];
  }

  get unlockedBadges(): number {
    return this.badges.filter((b) => b.unlocked).length;
  }

  trackByIndex(i: number) {
    return i;
  }
}
