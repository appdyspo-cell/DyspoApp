import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnDestroy,
  ViewChild,
} from '@angular/core';

/** Premier impact du fantôme (0,25 s + 45 % de sa chute de 1,1 s) : départ des confettis */
export const CELEBRATION_BURST_MS = 745;
/** Durée totale d'affichage, entrée comprise */
export const CELEBRATION_SHOWN_MS = 3400;
/** Zoom de sortie (comme l'écran de démarrage) et fondu vers la page suivante */
export const CELEBRATION_LEAVE_MS = 800;

interface Confetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  round: boolean;
  color: string;
  angle: number;
  spin: number;
  life: number;
}

/**
 * Pop-up plein écran : le fantôme tombe, rebondit et fait un clin d'œil, avec des
 * confettis aux 4 couleurs de statut. Affiché par CelebrationService.
 */
@Component({
  selector: 'app-celebration',
  standalone: true,
  templateUrl: './celebration.component.html',
  styleUrls: ['./celebration.component.scss'],
})
export class CelebrationComponent implements AfterViewInit, OnDestroy {
  @Input() title = '';
  /** Suite du message, à la ligne et un peu plus petite */
  @Input() text = '';

  @ViewChild('canvas') canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('card') cardRef!: ElementRef<HTMLElement>;

  private timer?: ReturnType<typeof setTimeout>;
  private frame = 0;

  constructor(private zone: NgZone) {}

  ngAfterViewInit() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // Hors zone Angular : l'animation ne doit pas déclencher la détection de changements
    this.zone.runOutsideAngular(() => {
      this.timer = setTimeout(() => this.explode(), CELEBRATION_BURST_MS);
    });
  }

  ngOnDestroy() {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
  }

  private explode() {
    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const css = getComputedStyle(document.documentElement);
    const colors = [
      ['--d-dyspo', '#7ae198'],
      ['--d-dyspo-kids', '#48a1c3'],
      ['--d-free', '#f5c842'],
      ['--d-no-dyspo', '#f95812'],
    ].map(([name, fallback]) => css.getPropertyValue(name).trim() || fallback);

    const rect = this.cardRef.nativeElement.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rnd = (min: number, max: number) => min + Math.random() * (max - min);

    // Départ depuis le bord du pop-up, dans toutes les directions
    const pieces: Confetti[] = Array.from({ length: 150 }, (_, i) => {
      const dir = rnd(0, Math.PI * 2);
      const speed = rnd(220, 720);
      const round = i % 3 === 0;
      const size = rnd(6, 11);
      return {
        x: cx + Math.cos(dir) * rect.width * 0.44,
        y: cy + Math.sin(dir) * rect.height * 0.44,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed - 160,
        w: size,
        h: round ? size : size * rnd(0.4, 0.7),
        round,
        color: colors[i % colors.length],
        angle: rnd(0, Math.PI * 2),
        spin: rnd(-9, 9),
        life: rnd(1.6, 2.4),
      };
    });

    let last = performance.now();
    let age = 0;
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      age += dt;
      ctx.clearRect(0, 0, width, height);

      let alive = false;
      for (const p of pieces) {
        if (age >= p.life) continue;
        alive = true;
        const drag = Math.exp(-1.6 * dt);
        p.vx *= drag;
        p.vy = p.vy * drag + 620 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;

        ctx.save();
        ctx.globalAlpha = Math.min(1, (p.life - age) / 0.5);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Le papier tourne sur lui-même : largeur apparente variable
          ctx.scale(Math.cos(p.angle * 1.7), 1);
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      if (alive) this.frame = requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, width, height);
    };
    this.frame = requestAnimationFrame(draw);
  }
}
