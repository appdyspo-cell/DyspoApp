import {
  Component,
  ChangeDetectorRef,
  Input,
  Output,
  EventEmitter,
  forwardRef,
  AfterViewInit,
  ElementRef,
  ViewChild,
} from '@angular/core';
import { format } from 'date-fns';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  CalendarDay,
  CalendarMonth,
  CalendarOriginal,
  PickMode,
} from '../calendar.model';
import { defaults, pickModes } from '../config';
import { ActionSheetController, GestureController, ModalController } from '@ionic/angular';
import { StatusPickerComponent } from './status-picker.component';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { UserDyspoStatus } from 'src/app/models/models';
import { UserService } from 'src/app/services/user.service';

export interface BrushChange {
  day: CalendarDay;
  previous: UserDyspoStatus;
}

export const MONTH_VALUE_ACCESSOR: any = {
  provide: NG_VALUE_ACCESSOR,
  useExisting: forwardRef(() => MonthComponent),
  multi: true,
};

@Component({
    // eslint-disable-next-line @angular-eslint/component-selector
    selector: 'ion-calendar-month',
    providers: [MONTH_VALUE_ACCESSOR],
    styleUrls: ['./month.component.scss'],
    // tslint:disable-next-line:use-host-property-decorator
    // eslint-disable-next-line @angular-eslint/no-host-metadata-property
    host: {
        '[class.component-mode]': 'componentMode',
    },
    template: `
    <div
      [class]="color"
      #calendarmonth
      (panend)="onPanEnd($event)"
      (panmove)="onPanMove($event)"
      (swipeleft)="onSwipeLeft($event)"
      (swiperight)="onSwipeRight($event)"
    >
      <ng-template [ngIf]="!_isRange" [ngIfElse]="rangeBox">
        <div class="days-box">
          <ng-template ngFor let-day [ngForOf]="month?.days || []">
            <div
              class="days p-day"
              style="position: relative;"
              [id]="'divday-' + day.time"
              [class.is-holidays-day]="day.isHolidays"
              [class.is-holidays-first]="day.isHolidaysFirst"
              [class.is-holidays-last]="day.isHolidaysLast"
            >
              <ng-container *ngIf="day">
                <button
                  type="button"
                  [id]="'btnday-' + day.time"
                  [class]="'days-btn ' + day.cssClass"
                  [class.p-day]="true"
                  [class.today]="day.isToday"
                  (tap)="onSelected(day, $event)"
                  (doubletap)="onDoubleTap($event, day)"
                  (press)="onLongPress($event, day)"
                  [class.marked]="day.marked"
                  [class.last-month-day]="day.isLastMonth"
                  [class.next-month-day]="day.isNextMonth"
                  [class.on-selected]="isSelected(day.time)"
                  [class.on-selected-pan]="isSelectedPan(day.time)"
                  [ngClass]="getDyspoClass(day)"
                  [class.on-selected-dyspo-kids]="
                    day.userDyspo === userDyspoStatus.DYSPOWITHKIDS
                  "
                  [class.on-selected-dyspo]="
                    day.userDyspo === userDyspoStatus.DYSPO
                  "
                  [class.on-selected-no-dyspo]="
                    day.userDyspo === userDyspoStatus.NODYSPO
                  "
                  [class.is-holidays]="day.isHolidays"
                  [disabled]="day.disable"
                  [attr.aria-label]="getDayLabel(day) | date : DAY_DATE_FORMAT"
                >
                  <p
                    [id]="'day-' + day.time"
                    class="p-day"
                    [class.p-selected]="
                      day.userDyspo === userDyspoStatus.DYSPOWITHKIDS ||
                      day.userDyspo === userDyspoStatus.DYSPO ||
                      day.userDyspo === userDyspoStatus.NODYSPO
                    "
                  >
                    {{ day.title }}
                  </p>
                  <small *ngIf="day.subTitle">{{ day?.subTitle }}</small>
                </button>
                <div *ngIf="!day.isLastMonth && !day.isNextMonth && hasEventOn(day.time)"
                     [class.event-badge]="!hasCommonEventOn(day.time)"
                     [class.common-event-badge]="hasCommonEventOn(day.time)"
                     [attr.data-event-type]="eventTypeOn(day.time)"></div>
              </ng-container>
            </div>
          </ng-template>
        </div>
      </ng-template>

      <ng-template #rangeBox>
        <div class="days-box">
          <ng-template ngFor let-day [ngForOf]="month?.days || []">
            <div
              class="days"
              [class.startSelection]="isStartSelection(day)"
              [class.endSelection]="isEndSelection(day)"
              [class.is-first-wrap]="day?.isFirst"
              [class.is-last-wrap]="day?.isLast"
              [class.between]="isBetween(day)"
            >
              <ng-container *ngIf="day">
                <button
                  id="xf"
                  type="button"
                  [class]="'days-btn ' + day.cssClass"
                  [class.today]="day.isToday"
                  (click)="onSelected(day, $event)"
                  [class.marked]="day.marked"
                  [class.last-month-day]="day.isLastMonth"
                  [class.next-month-day]="day.isNextMonth"
                  [class.is-first]="day.isFirst"
                  [class.is-last]="day.isLast"
                  [class.on-selected-dyspo-kids]="
                    day.userDyspo === userDyspoStatus.DYSPOWITHKIDS
                  "
                  [class.on-selected-dyspo]="
                    day.userDyspo === userDyspoStatus.DYSPO
                  "
                  [class.on-selected]="isSelected(day.time)"
                  [disabled]="day.disable"
                >
                  <p [id]="'day-' + day.time">{{ day.title }}</p>
                  <small *ngIf="day.subTitle">{{ day?.subTitle }}</small>
                </button>
              </ng-container>
            </div>
          </ng-template>
        </div>
      </ng-template>
    </div>
  `,
    standalone: false
})
export class MonthComponent implements ControlValueAccessor, AfterViewInit {
  //@ViewChild('calendarmonth', { static: true }) myElement!: ElementRef;

  @ViewChild('calendarmonth', { read: ElementRef }) myElement!: ElementRef;
  @Input() componentMode = false;
  @Input()
  public month!: CalendarMonth;
  @Input()
  public pickMode!: PickMode | string | undefined;
  @Input()
  public isSaveHistory!: boolean;
  @Input()
  public id!: any;
  @Input()
  public readonly = false;
  @Input()
  public color?: string = defaults.COLOR;
  @Input()
  public filterDyspo: string | null = null;
  @Input()
  public eventDates: Set<string> = new Set();
  @Input()
  public commonEventDates: Set<string> = new Set();
  /** Type du premier événement de chaque jour (YYYY-MM-DD) → couleur de la pastille */
  @Input()
  public eventTypes: Map<string, string> = new Map();
  /**
   * Mode « pinceau » (remplissage des dyspos) : statut appliqué aux jours touchés
   * ou balayés. null = comportement historique (cycle des statuts au toucher).
   */
  @Input()
  public brush: UserDyspoStatus | null = null;

  @Output()
  public longPressDay = new EventEmitter<CalendarDay>();
  /** Jours modifiés par le pinceau (fin d'un toucher ou d'un glisser), avec leur ancien statut */
  @Output()
  public painted = new EventEmitter<BrushChange[]>();
  @Output()
  // eslint-disable-next-line @angular-eslint/no-output-native
  public change: EventEmitter<CalendarDay[]> = new EventEmitter();

  @Output()
  // eslint-disable-next-line @angular-eslint/no-output-native
  public selectReadOnly: EventEmitter<CalendarDay[]> = new EventEmitter();
  @Output()
  // eslint-disable-next-line @angular-eslint/no-output-native
  public select: EventEmitter<CalendarDay> = new EventEmitter();
  @Output()
  public selectStart: EventEmitter<CalendarDay> = new EventEmitter();
  @Output()
  public selectEnd: EventEmitter<CalendarDay> = new EventEmitter();

  @Output()
  public onSwipedLeft: EventEmitter<string> = new EventEmitter();
  @Output()
  public onSwipedRight: EventEmitter<string> = new EventEmitter();

  public _date: Array<CalendarDay | null> = [null, null];
  _isInit = false;
  public _onChanged!: Function;
  public _onTouched!: Function;

  readonly DAY_DATE_FORMAT = 'MMMM dd, yyyy';
  longPressedDay: CalendarDay | undefined;
  startDay: CalendarDay | undefined;
  startDayIndex = -1;

  _selectedPanDays: CalendarDay[] = [];
  userDyspoStatus = UserDyspoStatus;

  /** Glisser au pinceau en cours : statut d'origine des jours colorés pendant le geste */
  private _brushOriginals = new Map<number, UserDyspoStatus>();
  private _brushStartIndex = -1;

  get _isRange(): boolean {
    return this.pickMode === pickModes.RANGE;
  }

  constructor(
    public ref: ChangeDetectorRef,
    private gestureCtrl: GestureController,
    private actionSheetCtrl: ActionSheetController,
    private modalCtrl: ModalController,
    public userSvc: UserService
  ) {}

  hasEventOn(time: number): boolean {
    return this.eventDates.has(format(new Date(time), 'yyyy-MM-dd'));
  }

  eventTypeOn(time: number): string | null {
    return this.eventTypes.get(format(new Date(time), 'yyyy-MM-dd')) ?? null;
  }

  hasCommonEventOn(time: number): boolean {
    return this.commonEventDates.has(format(new Date(time), 'yyyy-MM-dd'));
  }

  getDyspoClass(day: CalendarDay): { [klass: string]: boolean } {
    const classes: { [klass: string]: boolean } = {};
    classes['out-of-month'] = !!(day.isLastMonth || day.isNextMonth);

    if (this.filterDyspo && !day.isLastMonth && !day.isNextMonth) {
      if (this.filterDyspo === 'holidays') {
        classes['filter-dimmed'] = !day.isHolidays;
      } else {
        classes['filter-dimmed'] = day.userDyspo !== this.filterDyspo;
      }
    }

    return classes;
  }

  onPanEnd(ev: any) {
    console.log('pan end');
    if (this.readonly) {
      console.log('Read Only Mode');
      return;
    }
    if (this.brush) {
      this.finishBrushGesture();
      return;
    }
    // Un geste rapide (swipe de navigation) déclenche aussi panend — on l'ignore
    // pour éviter d'afficher la feuille de sélection de statut par erreur.
    if (Math.abs(ev.velocityX) > 0.3) {
      this.startDayIndex = -1;
      this._selectedPanDays = [];
      return;
    }
    console.log('_selectedPanDays ', this._selectedPanDays);
    console.log('_date ', this._date);
    if (this._selectedPanDays?.length > 0) {
      this.presentAction();
    } else {
      this.startDayIndex = -1;
      this._selectedPanDays = [];
    }
  }

  onSwipeLeft(ev: any) {
    // Pinceau : un glisser sur plusieurs jours colorie, il ne change pas de mois
    if (this.brush && this.finishBrushGesture(true) > 1) return;
    // Le swipe de navigation prend toujours la priorité sur la sélection multi-jours.
    // On efface la sélection en cours (créée par panmove) pour ne pas la confondre
    // avec un glissement intentionnel de sélection de jours.
    this.startDayIndex = -1;
    this._selectedPanDays = [];
    Haptics.impact({ style: ImpactStyle.Light });
    this.onSwipedLeft.emit(ev);
  }

  onSwipeRight(ev: any) {
    // Pinceau : un glisser sur plusieurs jours colorie, il ne change pas de mois
    if (this.brush && this.finishBrushGesture(true) > 1) return;
    this.startDayIndex = -1;
    this._selectedPanDays = [];
    Haptics.impact({ style: ImpactStyle.Light });
    this.onSwipedRight.emit(ev);
  }

  onPanMove(ev: any) {
    if (this.readonly) {
      console.log('Read Only Mode');

      return;
    }
    const targetElement = document.elementFromPoint(ev.center.x, ev.center.y);

    if (this.brush) {
      this.brushMove(targetElement);
      return;
    }

    if (targetElement && targetElement.classList.contains('p-day')) {
      // L'élément Ionic survolé a été trouvé

      const targetDayObj = this.getCalendarDayFromId(targetElement.id);
      if (targetDayObj) {
        const targetDayIndex: number = targetDayObj.index;
        const targetDay: CalendarDay = targetDayObj.day;

        if (!this.startDay || this.startDayIndex < 0) {
          this.startDay = targetDay;
          this.startDayIndex = targetDayIndex as number;
          this._selectedPanDays.push(this.startDay);
        } else if (targetDayIndex !== this.startDayIndex) {
          this._selectedPanDays = [];

          // On recupere l'intervalle des dates
          for (let i = this.startDayIndex; i <= targetDayIndex; i++) {
            //this.month.days[i].selected = true;
            //this.month.days[i].subTitle = '*';
            //this.select.emit(this.month.days[i]);
            // this._date.push(this.month.days[i]);
            this._selectedPanDays.push(this.month.days[i]);
          }
        } else if (targetDayIndex === this.startDayIndex) {
          this._selectedPanDays = [this.startDay];
        }
      }
    }
  }

  updateDays(action: UserDyspoStatus) {
    this._selectedPanDays.forEach((item) => {
      //item.selected = true;
      // item.subTitle = action;
      item.userDyspo = action;
      //this.select.emit(item);

      const index = this._date.findIndex(
        (e) => e !== null && e.time === item.time
      );

      if (index === -1) {
        this._date.push(item);
      }

      //console.log(item);
    });

    console.log(this._date);
    this.change.emit((this._date as CalendarDay[]).filter((e) => e !== null));
    // this.startDay = undefined;
    this.startDayIndex = -1;
    this._selectedPanDays = [];
    this.ref.detectChanges();
  }

  async presentAction() {
    const buttons = [];
    buttons.push({
      text: 'Dyspo!',
      cssClass: 'dyspo-sheet-dyspo',
      data: { action: UserDyspoStatus.DYSPO },
    });
    if (this.userSvc.userInfo?.with_kids) {
      buttons.push({
        text: 'Kid(s)',
        cssClass: 'dyspo-sheet-dyspo-with-kids',
        data: { action: UserDyspoStatus.DYSPOWITHKIDS },
      });
    }
    buttons.push({
      text: 'Pas dyspo',
      cssClass: 'dyspo-sheet-no-dyspo',
      data: { action: UserDyspoStatus.NODYSPO },
    });
    const actionSheet = await this.actionSheetCtrl.create({
      header: 'Saisissez vos disponibilités',
      cssClass: 'dyspo-sheet',
      buttons,
    });
    await actionSheet.present();

    const result = await actionSheet.onDidDismiss();
    if (result.data) {
      this.updateDays(result.data.action);
    } else {
      this.startDayIndex = -1;
      this._selectedPanDays = [];
    }
  }

  ngAfterViewInit(): void {
    console.log('after view init month comp');
    this._isInit = true;
    // Les gestes (tap, doubletap, press, swipeleft, swiperight, panmove, panend) sont
    // gérés par le HammerModule d'Angular configuré dans app.module.ts.
    // Ne PAS créer un second Hammer.Manager ici : deux instances sur le même élément
    // entrent en conflit sur touch-action et empêchent la reconnaissance des swipes.
  }

  get value() {
    return this._date;
  }

  writeValue(obj: any): void {
    if (Array.isArray(obj)) {
      this._date = obj;
    }
  }

  registerOnChange(fn: any): void {
    this._onChanged = fn;
  }

  registerOnTouched(fn: any): void {
    this._onTouched = fn;
  }

  trackByTime(item: CalendarOriginal) {
    return item ? item.time : 0;
  }

  isEndSelection(day: CalendarDay): boolean {
    if (!day) return false;
    if (
      this.pickMode !== pickModes.RANGE ||
      !this._isInit ||
      this._date[1] === null
    ) {
      return false;
    }

    return this._date[1].time === day.time;
  }

  getDayLabel(day: CalendarDay) {
    return new Date(day.time);
  }

  isBetween(day: CalendarDay): boolean {
    if (!day) return false;

    if (this.pickMode !== pickModes.RANGE || !this._isInit) {
      return false;
    }

    if (this._date[0] === null || this._date[1] === null) {
      return false;
    }

    const start = this._date[0].time;
    const end = this._date[1].time;

    return day.time < end && day.time > start;
  }

  isStartSelection(day: CalendarDay): boolean {
    if (!day) return false;
    if (
      this.pickMode !== pickModes.RANGE ||
      !this._isInit ||
      this._date[0] === null
    ) {
      return false;
    }

    return this._date[0].time === day.time && this._date[1] !== null;
  }

  oldisSelected(time: number): boolean {
    if (Array.isArray(this._date) && this._date.length > 0) {
      if (this.pickMode !== pickModes.MULTI) {
        if (this._date[0] !== null) {
          return time === this._date[0].time;
        }

        if (this._date[1] !== null) {
          return time === this._date[1].time;
        }
      } else {
        return (
          this._date.findIndex((e) => e !== null && e.time === time) !== -1
        );
      }
    } else {
      return false;
    }

    return false;
  }

  isSelected(time: number): boolean {
    return false;
  }

  isSelectedPan(time: number): boolean {
    if (
      Array.isArray(this._selectedPanDays) &&
      this._selectedPanDays.length > 0
    ) {
      if (this.pickMode !== pickModes.MULTI) {
        if (this._selectedPanDays[0] !== null) {
          return time === this._selectedPanDays[0].time;
        }

        if (this._selectedPanDays[1] !== null) {
          return time === this._selectedPanDays[1].time;
        }
      } else {
        return (
          this._selectedPanDays.findIndex(
            (e) => e !== null && e.time === time
          ) !== -1
        );
      }
    } else {
      return false;
    }

    return false;
  }

  async onSelected(item: CalendarDay, event?: any): Promise<void> {
    if (this.readonly) {
      console.log('Read Only Mode');
      if (this.pickMode === pickModes.MULTI) {
        this.selectReadOnly.emit([item]);
      }
      return;
    }

    if (this.brush) {
      if (item.userDyspo !== this.brush) {
        const previous = item.userDyspo ?? UserDyspoStatus.UNDEFINED;
        item.userDyspo = this.brush;
        Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
        this.painted.emit([{ day: item, previous }]);
        this.ref.detectChanges();
      }
      return;
    }

    // // Handle double tap
    // const currentTime = new Date().getTime();
    // const tapDelay = 300; // Délai en millisecondes pour considérer le double tap

    // if (currentTime - this.lastTap < tapDelay) {
    //   // Double tap détecté
    //   console.log('Double tap détecté');
    //   return;
    // } else {
    //   // Pas de double tap, mise à jour du dernier tap
    //   this.lastTap = currentTime;
    // }

    console.log('tap Day');
    // item.selected = true;
    // this.select.emit(item);
    if (this.pickMode === pickModes.SINGLE) {
      this._date[0] = item;
      this.change.emit(this._date as CalendarDay[]);
      return;
    }

    if (this.pickMode === pickModes.RANGE) {
      if (this._date[0] === null) {
        this._date[0] = item;
        this.selectStart.emit(item);
      } else if (this._date[1] === null) {
        if (this._date[0].time < item.time) {
          this._date[1] = item;
          this.selectEnd.emit(item);
        } else {
          this._date[1] = this._date[0];
          this.selectEnd.emit(this._date[0]);
          this._date[0] = item;
          this.selectStart.emit(item);
        }
      } else if (this._date[0].time > item.time) {
        this._date[0] = item;
        this.selectStart.emit(item);
      } else if (this._date[1].time < item.time) {
        this._date[1] = item;
        this.selectEnd.emit(item);
      } else {
        this._date[0] = item;
        this.selectStart.emit(item);
        this._date[1] = null;
      }

      this.change.emit(this._date as CalendarDay[]);
      return;
    }

    // if (this.pickMode === pickModes.MULTI) {
    //   const index = this._date.findIndex(
    //     (e) => e !== null && e.time === item.time
    //   );

    //   if (index === -1) {
    //     this._date.push(item);
    //   } else {
    //     this._date.splice(index, 1);
    //   }
    //   this.change.emit((this._date as CalendarDay[]).filter((e) => e !== null));
    // }
    if (this.pickMode === pickModes.MULTI) {
      if (this.userSvc.userInfo?.with_kids) {
        if (item.userDyspo === UserDyspoStatus.DYSPO) {
          item.userDyspo = UserDyspoStatus.DYSPOWITHKIDS;
        } else if (item.userDyspo === UserDyspoStatus.DYSPOWITHKIDS) {
          item.userDyspo = UserDyspoStatus.NODYSPO;
        } else if (item.userDyspo === UserDyspoStatus.NODYSPO) {
          item.userDyspo = UserDyspoStatus.UNDEFINED;
        } else {
          item.userDyspo = UserDyspoStatus.DYSPO;
        }
      } else {
        if (
          item.userDyspo === UserDyspoStatus.DYSPO ||
          item.userDyspo === UserDyspoStatus.DYSPOWITHKIDS
        ) {
          item.userDyspo = UserDyspoStatus.NODYSPO;
        } else if (item.userDyspo === UserDyspoStatus.NODYSPO) {
          item.userDyspo = UserDyspoStatus.UNDEFINED;
        } else {
          item.userDyspo = UserDyspoStatus.DYSPO;
        }
      }
      this.change.emit([item]);
    }
  }

  async onDoubleTap(ev: any, day: CalendarDay) {
    console.log('doubletap ', ev, day);
    // if (day.userDyspo === UserDyspoStatus.DYSPOWITHKIDS) {
    //   day.userDyspo = UserDyspoStatus.DYSPO;

    //   day.subTitle = 'nokids';
    // } else {
    //   day.userDyspo = UserDyspoStatus.DYSPOWITHKIDS;
    //   day.subTitle = 'kids';
    // }
    // await Haptics.impact({ style: ImpactStyle.Heavy });
  }

  async onLongPress(ev: any, day: CalendarDay) {
    if (this.readonly && !day.isLastMonth && !day.isNextMonth) {
      await Haptics.impact({ style: ImpactStyle.Heavy });
      this.longPressDay.emit(day);
    }
  }
  onPan(ev: any) {
    console.log('pan ', ev);
    //console.log(day);
    console.log(ev.target);
  }

  /** Glisser au pinceau : colorie en direct tous les jours entre le début du geste et le doigt */
  private brushMove(targetElement: Element | null) {
    if (!targetElement || !targetElement.classList.contains('p-day')) return;
    const target = this.getCalendarDayFromId(targetElement.id);
    if (!target) return;

    if (this._brushStartIndex < 0) this._brushStartIndex = target.index;
    const from = Math.min(this._brushStartIndex, target.index);
    const to = Math.max(this._brushStartIndex, target.index);

    let changed = false;
    this.month.days.forEach((day: CalendarDay, i: number) => {
      if (!day) return;
      const inRange = i >= from && i <= to;
      if (inRange) {
        if (!this._brushOriginals.has(day.time)) {
          this._brushOriginals.set(day.time, day.userDyspo ?? UserDyspoStatus.UNDEFINED);
        }
        if (day.userDyspo !== this.brush) {
          day.userDyspo = this.brush!;
          changed = true;
        }
      } else if (this._brushOriginals.has(day.time)) {
        // Le doigt est revenu en arrière : le jour reprend son statut d'origine
        day.userDyspo = this._brushOriginals.get(day.time)!;
        this._brushOriginals.delete(day.time);
        changed = true;
      }
    });
    if (changed) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      this.ref.detectChanges();
    }
  }

  /**
   * Termine le glisser au pinceau et émet les jours réellement modifiés.
   * Retourne le nombre de jours couverts par le geste (0 si aucun geste en cours).
   */
  private finishBrushGesture(fromSwipe = false): number {
    const covered = this._brushOriginals.size;
    if (covered === 0) {
      this._brushStartIndex = -1;
      return 0;
    }
    const changes: BrushChange[] = [];
    this._brushOriginals.forEach((previous, time) => {
      const day = this.month.days.find((d: CalendarDay) => d && d.time === time);
      if (day && previous !== day.userDyspo) changes.push({ day, previous });
    });
    this._brushOriginals.clear();
    this._brushStartIndex = -1;
    if (fromSwipe && covered === 1 && changes.length) {
      // Swipe de navigation qui a commencé sur un jour : on annule ce coloriage
      changes.forEach((c) => (c.day.userDyspo = c.previous));
      this.ref.detectChanges();
      return 1;
    }
    if (changes.length) this.painted.emit(changes);
    this.ref.detectChanges();
    return covered;
  }

  getCalendarDayFromId(id: string): any {
    console.log('get Calendar day from', id);
    if (Array.isArray(this.month.days)) {
      let idCut = '';
      if (id.startsWith('day-')) {
        idCut = id.substring(id.lastIndexOf('-') + 1);
      } else if (id.startsWith('btnday-') || id.startsWith('divday-')) {
        idCut = id.substring(id.lastIndexOf('-') + 1);
      }
      const index = this.month.days.findIndex((el: CalendarDay) => {
        return 'day-' + el.time === 'day-' + idCut;
      });
      if (index >= 0) {
        console.log();
        return {
          index,
          day: this.month.days[index],
        };
      }
      return undefined;
    } else {
      return undefined; // Retourner un tableau vide ou une autre valeur par défaut si la propriété days n'est pas un tableau valide
    }
  }
}
