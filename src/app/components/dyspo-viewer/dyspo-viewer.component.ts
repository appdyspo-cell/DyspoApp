import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { ModalController } from '@ionic/angular';
import { enablePhotoZoom } from './photo-zoom';
import { UtilsService } from 'src/app/services/utils.service';
import { LoggerService } from 'src/app/services/logger.service';
import { UserService } from 'src/app/services/user.service';
import { MediaService } from 'src/app/services/media.service';

@Component({
    selector: 'app-dyspo-viewer',
    templateUrl: './dyspo-viewer.component.html',
    styleUrls: ['./dyspo-viewer.component.scss'],
    standalone: false
})
export class DyspoViewerComponent implements OnInit, AfterViewInit, OnDestroy {
  image!: string;
  url: any;
  @ViewChild('stage') stageRef!: ElementRef<HTMLElement>;
  @ViewChild('photo') photoRef!: ElementRef<HTMLElement>;
  private disableZoom?: () => void;
  private saving = false;

  constructor(
    private modalCtrl: ModalController,
    private utils: UtilsService,
    private logger: LoggerService,
    private userSvc: UserService,
    private mediaSvc: MediaService,
    private zone: NgZone
  ) {}

  ngOnInit() {
    this.url = this.image;
  }

  ngAfterViewInit() {
    // Hors zone Angular : les gestes ne doivent pas déclencher la détection de changements
    this.disableZoom = this.zone.runOutsideAngular(() =>
      enablePhotoZoom(
        this.stageRef.nativeElement,
        this.photoRef.nativeElement,
        () => this.zone.run(() => this.close()),
        () => this.zone.run(() => this.saveToGallery())
      )
    );
  }

  ngOnDestroy() {
    this.disableZoom?.();
  }

  close() {
    this.modalCtrl.dismiss();
  }

  /** Appui long : menu du téléphone (« Enregistrer l'image », envoi vers une autre appli…) */
  async saveToGallery() {
    // Sur le web, le clic droit du navigateur suffit
    if (!Capacitor.isNativePlatform() || this.saving) return;
    this.saving = true;
    Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    this.utils.showLoader();
    try {
      const uri = await this.mediaSvc.downloadToCache(this.image);
      this.utils.hideLoader();
      await this.mediaSvc.shareFile(uri);
    } catch (err: any) {
      // Menu refermé sans rien choisir : ce n'est pas une erreur
      if (/cancel/i.test(err?.message ?? '')) return;
      this.utils.hideLoader();
      this.logger.sendError(err, 'saveToGallery', this.userSvc.userInfo?.uid!);
      this.utils.showToastError("La photo n'a pas pu être enregistrée");
    } finally {
      this.saving = false;
    }
  }
}
