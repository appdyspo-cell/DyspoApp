import { Injectable, NgZone } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import {
  Firestore,
  collection,
  deleteField,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from '@angular/fire/firestore';
import { Share } from '@capacitor/share';
import { isAfter, parseISO } from 'date-fns';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { AgendaEvent, JoinRequest } from '../models/models';

/** Demande de participation en attente sur un événement que je gère (liste des notifications) */
export interface PendingJoinRequest {
  event: AgendaEvent;
  request: JoinRequest;
}

/** Aperçu renvoyé par la fonction getSharedEvent (jamais l'adresse ni la liste des participants) */
export interface SharedEventPreview {
  title: string;
  type: string;
  typeLabel: string;
  dateLabel: string;
  startISO: string;
  city: string;
  avatar: string;
  adminUid: string;
  adminFirstname: string;
  adminAvatar: string;
  participants: number;
  /** none = pas invité, requested = demande en attente, invited / member = déjà dans l'événement */
  state: 'none' | 'requested' | 'invited' | 'member';
  eventUid: string | null;
}

// Sous-domaine hello.dyspo.app (Firebase Hosting ; dyspo.app reste le site internet) ; même page servie aussi sur dyspo-2bb43.web.app/e/<code>
export const SHARE_BASE_URL = 'https://hello.dyspo.app/e/';

/**
 * Partage d'un événement par lien (WhatsApp, SMS…) et demandes de participation.
 * Les écritures sensibles (demandes, acceptation) passent par les fonctions serveur
 * du codebase « growth » ; seul le code du lien est écrit depuis l'app.
 */
@Injectable({
  providedIn: 'root',
})
export class ShareService {
  constructor(
    private firestore: Firestore,
    private functions: Functions,
    private zone: NgZone
  ) {}

  // ── Demandes en attente sur mes événements (notifications) ─────────────────
  private pendingSubject = new BehaviorSubject<PendingJoinRequest[]>([]);
  /** Toutes les demandes en attente sur les événements à venir que je peux gérer */
  pendingJoinRequests$: Observable<PendingJoinRequest[]> = this.pendingSubject.asObservable();
  private pendingWatchers = new Map<string, () => void>();
  private pendingByEvent = new Map<string, PendingJoinRequest[]>();
  private pendingEventsSub?: Subscription;
  private pendingEvents = new Map<string, AgendaEvent>();

  /**
   * Écoute les demandes de participation des événements à venir que je gère
   * (admin ou éditeur, événement partagé). Appelé à la connexion.
   */
  watchMyJoinRequests(uid: string, events$: Observable<AgendaEvent[]>) {
    this.stopWatchingMyJoinRequests();
    this.pendingEventsSub = events$.subscribe((events) => {
      const now = new Date();
      const wanted = new Map<string, AgendaEvent>();
      for (const ev of events) {
        if (!ev?.uid || !this.canManage(ev, uid)) continue;
        if (!ev.share_token && !ev.is_multi) continue;
        if (ev.endISO && !isAfter(parseISO(ev.endISO), now)) continue;
        wanted.set(ev.uid, ev);
      }
      this.pendingEvents = wanted;
      // Arrêter les écoutes des événements qui ne sont plus concernés
      for (const [id, stop] of this.pendingWatchers) {
        if (!wanted.has(id)) {
          stop();
          this.pendingWatchers.delete(id);
          this.pendingByEvent.delete(id);
        }
      }
      // Démarrer les nouvelles écoutes, mettre à jour l'événement des autres
      for (const [id, ev] of wanted) {
        if (!this.pendingWatchers.has(id)) {
          this.pendingWatchers.set(
            id,
            this.watchJoinRequests(id, (requests) => {
              const current = this.pendingEvents.get(id) ?? ev;
              this.pendingByEvent.set(id, requests.map((request) => ({ event: current, request })));
              this.emitPending();
            })
          );
        } else {
          const list = this.pendingByEvent.get(id);
          if (list) this.pendingByEvent.set(id, list.map((p) => ({ ...p, event: ev })));
        }
      }
      this.emitPending();
    });
  }

  stopWatchingMyJoinRequests() {
    this.pendingEventsSub?.unsubscribe();
    this.pendingEventsSub = undefined;
    this.pendingWatchers.forEach((stop) => stop());
    this.pendingWatchers.clear();
    this.pendingByEvent.clear();
    this.pendingEvents.clear();
    this.pendingSubject.next([]);
  }

  private emitPending() {
    const all: PendingJoinRequest[] = [];
    this.pendingByEvent.forEach((list) => all.push(...list));
    all.sort((a, b) => (b.request.created_ms ?? 0) - (a.request.created_ms ?? 0));
    // Les rappels onSnapshot peuvent arriver hors de la zone Angular : on y revient pour rafraîchir l'écran
    this.zone.run(() => this.pendingSubject.next(all));
  }

  /** L'admin et les éditeurs peuvent toujours partager ; les autres si le partage est autorisé */
  canShare(ev: AgendaEvent, uid: string | undefined): boolean {
    if (!uid || !ev?.uid) return false;
    if (ev.admin_uid === uid || ev.all_can_edit) return true;
    return ev.share_allowed === true && ev.members_uid?.includes(uid);
  }

  /** Peut répondre aux demandes et désactiver le lien : l'admin et les éditeurs */
  canManage(ev: AgendaEvent, uid: string | undefined): boolean {
    return !!uid && (ev?.admin_uid === uid || (ev?.all_can_edit === true && ev.members_uid?.includes(uid)));
  }

  private newToken(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  }

  /** Crée le code du lien s'il n'existe pas encore, et ouvre le partage du téléphone */
  async shareEvent(ev: AgendaEvent): Promise<void> {
    if (!ev.share_token) {
      const token = this.newToken();
      await updateDoc(doc(this.firestore, 'agenda_events', ev.uid!), { share_token: token });
      ev.share_token = token;
    }
    const url = SHARE_BASE_URL + ev.share_token;
    // Le lien est dans le texte : sur iOS, « Copier » ne garde que le premier élément partagé
    const text = `${ev.title || 'Un événement'} — rejoins-nous sur Dyspo ! ${url}`;
    try {
      const can = await Share.canShare();
      if (can.value) {
        await Share.share({ title: ev.title || 'Dyspo', text, dialogTitle: "Partager l'événement" });
        return;
      }
    } catch (err: any) {
      // Partage annulé par l'utilisateur : rien à faire
      if (String(err?.message || err).toLowerCase().includes('cancel')) return;
    }
    await navigator.clipboard?.writeText(url);
    throw new Error('COPIED');
  }

  /** Rend inutilisable le lien déjà envoyé ; un nouveau sera créé au prochain partage */
  async disableLink(ev: AgendaEvent): Promise<void> {
    await updateDoc(doc(this.firestore, 'agenda_events', ev.uid!), { share_token: deleteField() });
    delete ev.share_token;
  }

  async getSharedEvent(token: string): Promise<SharedEventPreview> {
    const res = await httpsCallable(this.functions, 'getSharedEvent')({ token });
    return res.data as SharedEventPreview;
  }

  async requestJoin(token: string): Promise<{ state: string; eventUid?: string }> {
    const res = await httpsCallable(this.functions, 'requestJoinEvent')({ token });
    return res.data as any;
  }

  async answerJoinRequest(eventUid: string, uid: string, accept: boolean): Promise<void> {
    await httpsCallable(this.functions, 'answerJoinRequest')({ eventUid, uid, accept });
  }

  /** Demandes en attente, en direct ; retourne la fonction d'arrêt */
  watchJoinRequests(eventUid: string, cb: (requests: JoinRequest[]) => void): () => void {
    const q = query(
      collection(this.firestore, `agenda_events/${eventUid}/join_requests`),
      orderBy('created_ms', 'asc')
    );
    return onSnapshot(
      q,
      (snap) => cb(snap.docs.map((d) => d.data() as JoinRequest)),
      () => cb([])
    );
  }
}
