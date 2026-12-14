import {
  Component,
  EventEmitter,
  forwardRef,
  Input,
  OnInit,
  Output,
  Provider,
} from '@angular/core';

import {
  CalendarComponentMonthChange,
  CalendarComponentOptions,
  CalendarComponentPayloadTypes,
  CalendarComponentTypeProperty,
  CalendarDay,
  CalendarMonth,
  InternalCalendarModalOptions,
} from '../calendar.model';
import { CalendarService } from '../services/calendar.service';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

import * as moment from 'moment';
import { defaults, pickModes } from '../config';
import { isIonIconsV4 } from '../utils/icons';
import { AgendaService } from 'src/app/services/agenda.service';
import { UtilsService } from 'src/app/services/utils.service';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { UserDyspoStatus } from 'src/app/models/models';
import { BrushChange } from './month.component';

export const ION_CAL_VALUE_ACCESSOR: Provider = {
  provide: NG_VALUE_ACCESSOR,
  useExisting: forwardRef(() => CalendarComponent),
  multi: true,
};

interface CompatibleIcons {
  caretDown: string;
  caretUp: string;
  chevronBack: string;
  chevronForward: string;
}

@Component({
    // eslint-disable-next-line @angular-eslint/component-selector
    selector: 'ion-calendar',
    providers: [ION_CAL_VALUE_ACCESSOR],
    styleUrls: ['./calendar.component.scss'],
    template: `
    <div class="title">
      <ion-button
        *ngIf="_showToggleButtons"
        type="button"
        fill="clear"
        class="cal-nav-btn back"
        [disabled]="!canBack()"
        (click)="prev()"
      >
        <ion-icon slot="icon-only" [name]="_compatibleIcons.chevronBack"></ion-icon>
      </ion-button>
      <div *ngIf="!_showToggleButtons" class="cal-nav-spacer"></div>

      <!-- Le mois n'est pas encore calculé au tout premier affichage -->
      <ng-container *ngIf="monthOpt?.original">
      <ng-template [ngIf]="_showMonthPicker" [ngIfElse]="title">
        <ion-button
          fill="clear"
          class="switch-btn"
          [attr.aria-label]="getDate(monthOpt.original.time) | date : MONTH_DATE_FORMAT"
          (click)="switchView()"
        >
          {{ _monthFormat(monthOpt.original.time) }}
          <ion-icon
            class="arrow-dropdown"
            [name]="_view === 'days' ? _compatibleIcons.caretDown : _compatibleIcons.caretUp"
          ></ion-icon>
        </ion-button>
      </ng-template>
      <ng-template #title>
        <div
          class="switch-btn"
          [attr.aria-label]="getDate(monthOpt.original.time) | date : MONTH_DATE_FORMAT"
        >
          {{ _monthFormat(monthOpt.original.time) }}
        </div>
      </ng-template>
      </ng-container>

      <ion-button
        *ngIf="_showToggleButtons"
        type="button"
        fill="clear"
        class="cal-nav-btn forward"
        [disabled]="!canNext()"
        (click)="next()"
      >
        <ion-icon slot="icon-only" [name]="_compatibleIcons.chevronForward"></ion-icon>
      </ion-button>
      <div *ngIf="!_showToggleButtons" class="cal-nav-spacer"></div>
    </div>
    <ng-template [ngIf]="_view === 'days'" [ngIfElse]="monthPicker">
      <ion-calendar-week
        color="transparent"
        [weekArray]="_d.weekdays || []"
        [weekStart]="_d.weekStart || 1"
      >
      </ion-calendar-week>

      <div [class]="'month-slide-wrapper ' + slideClass + (dayDrop ? ' days-drop' : '')">
        <ion-calendar-month
          [componentMode]="true"
          [(ngModel)]="_calendarMonthValue"
          [month]="monthOpt"
          [readonly]="readonly"
          [filterDyspo]="filterDyspo"
          [eventDates]="eventDates"
          [commonEventDates]="commonEventDates"
          [eventTypes]="eventTypes"
          [brush]="brush"
          (painted)="painted.emit($event)"
          (change)="onChanged($event)"
          (select)="select.emit($event)"
          (selectStart)="selectStart.emit($event)"
          (selectEnd)="selectEnd.emit($event)"
          (selectReadOnly)="selectReadOnly.emit($event)"
          (onSwipedLeft)="onSwipedLeft($event)"
          (onSwipedRight)="onSwipedRight($event)"
          (longPressDay)="longPressDay.emit($event)"
          [pickMode]="_d.pickMode"
          [color]="_d.color"
        >
        </ion-calendar-month>
      </div>
    </ng-template>

    <ng-template #monthPicker>
      <ion-calendar-month-picker
        [color]="_d.color"
        [monthFormat]="_options.monthPickerFormat || []"
        (select)="monthOnSelect($event)"
        [month]="monthOpt"
      >
      </ion-calendar-month-picker>
    </ng-template>
  `,
    standalone: false
})
export class CalendarComponent implements ControlValueAccessor, OnInit {
  _d!: InternalCalendarModalOptions;
  _options: CalendarComponentOptions = {
    showToggleButtons: true,
    showMonthPicker: true,
    monthPickerFormat: [
      'JAN',
      'FEV',
      'MAR',
      'AVR',
      'MAI',
      'JUN',
      'JUL',
      'AOU',
      'SEP',
      'OCT',
      'NOV',
      'DEC',
    ],
  };
  _view: 'month' | 'days' = 'days';
  _calendarMonthValue: CalendarDay[] = [{} as CalendarDay, {} as CalendarDay];
  _showToggleButtons = true;
  _compatibleIcons: CompatibleIcons;
  get showToggleButtons(): boolean {
    return this._showToggleButtons;
  }

  set showToggleButtons(value: boolean) {
    this._showToggleButtons = value;
  }

  _showMonthPicker = true;
  get showMonthPicker(): boolean {
    return this._showMonthPicker;
  }

  set showMonthPicker(value: boolean) {
    this._showMonthPicker = value;
  }

  public monthOpt!: CalendarMonth;
  public slideClass = '';
  /** Apparition des jours en cascade (voir month.component.scss) */
  public dayDrop = false;
  private dayDropTimer?: ReturnType<typeof setTimeout>;

  @Input()
  public format: string = defaults.DATE_FORMAT;
  @Input()
  public type: CalendarComponentTypeProperty = 'string';
  @Input()
  public readonly = false;
  @Input()
  public filterDyspo: string | null = null;
  @Input()
  public eventDates: Set<string> = new Set();
  @Input()
  public commonEventDates: Set<string> = new Set();
  @Input()
  public eventTypes: Map<string, string> = new Map();
  /** Mode pinceau : voir MonthComponent.brush */
  @Input()
  public brush: UserDyspoStatus | null = null;
  @Output()
  public painted = new EventEmitter<BrushChange[]>();
  @Output()
  // eslint-disable-next-line @angular-eslint/no-output-native
  public change: EventEmitter<CalendarComponentPayloadTypes> =
    new EventEmitter();
  @Output()
  public monthChange: EventEmitter<CalendarComponentMonthChange> =
    new EventEmitter();
  @Output()
  // eslint-disable-next-line @angular-eslint/no-output-native
  public select: EventEmitter<CalendarDay> = new EventEmitter();
  @Output()
  public selectStart: EventEmitter<CalendarDay> = new EventEmitter();
  @Output()
  public selectEnd: EventEmitter<CalendarDay> = new EventEmitter();
  @Output()
  public selectReadOnly: EventEmitter<CalendarDay[]> = new EventEmitter();
  @Output()
  public createMonthEvent: EventEmitter<CalendarMonth> = new EventEmitter();
  @Output()
  public longPressDay: EventEmitter<CalendarDay> = new EventEmitter();

  @Input()
  set options(value: CalendarComponentOptions) {
    this._options = value;
    this.initOpt();
    if (this.monthOpt && this.monthOpt.original) {
      // Guard: si le temps du mois actuel est invalide (peut arriver quand writeValue()
      // est appelé avant que pickMode soit 'multi'), on revient au mois courant.
      const t = this.monthOpt.original.time;
      this.monthOpt = this.createMonth((!t || isNaN(t)) ? new Date().getTime() : t);
    }
  }

  get options(): CalendarComponentOptions {
    return this._options;
  }

  readonly MONTH_DATE_FORMAT = 'MMMM yyyy';

  constructor(
    public calSvc: CalendarService,
    private agendaSvc: AgendaService,
    private utils: UtilsService
  ) {
    console.log('Create calen');
    if (isIonIconsV4()) {
      this._compatibleIcons = {
        caretDown: 'md-arrow-dropdown',
        caretUp: 'md-arrow-dropup',
        chevronBack: 'ios-arrow-back',
        chevronForward: 'ios-arrow-forward',
      };
    } else {
      this._compatibleIcons = {
        caretDown: 'caret-down-outline',
        caretUp: 'caret-up-outline',
        chevronBack: 'chevron-back-outline',
        chevronForward: 'chevron-forward-outline',
      };
    }
  }

  ngOnInit(): void {
    this.initOpt();
    this.monthOpt = this.createMonth(new Date().getTime());
    this.playDayDrop();
    console.log('Month opt', this.monthOpt);
  }

  /**
   * Les jours tombent l'un après l'autre. La classe est retirée ensuite, pour qu'une
   * mise à jour des données ne relance pas l'animation.
   */
  playDayDrop() {
    this.dayDrop = true;
    clearTimeout(this.dayDropTimer);
    this.dayDropTimer = setTimeout(() => { this.dayDrop = false; }, 1400);
  }

  getViewDate() {
    return this._handleType(this.monthOpt.original.time);
  }

  getDate(date: number) {
    return new Date(date);
  }

  setViewDate(value: CalendarComponentPayloadTypes) {
    this.monthOpt = this.createMonth(this._payloadToTimeNumber(value));
  }

  async switchView(): Promise<void> {
    // Check Save dyspos before change
    if (this.agendaSvc.isModified) {
      const canGo = await this.checkBeforeNavigate();
      if (canGo) {
        this._view = this._view === 'days' ? 'month' : 'days';
      }
    } else {
      this._view = this._view === 'days' ? 'month' : 'days';
    }
  }

  async checkBeforeNavigate(): Promise<boolean> {
    return this.utils.confirmAction({
      title: 'Voulez-vous vraiment quitter ?',
      message: 'Tous vos changements seront perdus',
      confirmText: 'Quitter',
      cancelText: 'Annuler',
      icon: 'exit-outline',
    });
  }

  async prev(): Promise<void> {
    if (this.agendaSvc.isModified) {
      const canGo = await this.checkBeforeNavigate();
      if (canGo) {
        if (this._view === 'days') {
          this.backMonth();
        } else {
          this.prevYear();
        }
      }
    } else {
      if (this._view === 'days') {
        this.backMonth();
      } else {
        this.prevYear();
      }
    }
  }

  async next(): Promise<void> {
    if (this.agendaSvc.isModified) {
      const canGo = await this.checkBeforeNavigate();
      if (canGo) {
        if (this._view === 'days') {
          this.nextMonth();
        } else {
          this.nextYear();
        }
      }
    } else {
      if (this._view === 'days') {
        this.nextMonth();
      } else {
        this.nextYear();
      }
    }
  }

  prevYear(): void {
    if (moment(this.monthOpt.original.time).year() === 1970) {
      return;
    }
    const backTime = moment(this.monthOpt.original.time)
      .subtract(1, 'year')
      .valueOf();
    this.monthOpt = this.createMonth(backTime);
  }

  nextYear(): void {
    const nextTime = moment(this.monthOpt.original.time)
      .add(1, 'year')
      .valueOf();
    this.monthOpt = this.createMonth(nextTime);
  }

  nextMonth(): void {
    const nextTime = moment(this.monthOpt.original.time)
      .add(1, 'months')
      .valueOf();
    this.monthChange.emit({
      oldMonth: this.calSvc.multiFormat(this.monthOpt.original.time),
      newMonth: this.calSvc.multiFormat(nextTime),
    });
    this.monthOpt = this.createMonth(nextTime);
    this.slideClass = 'page-flip-forward';
    this.playDayDrop();
    setTimeout(() => { this.slideClass = ''; }, 500);
  }

  canNext(): boolean {
    if (!this._d.to || this._view !== 'days') {
      return true;
    }
    return this.monthOpt.original.time < moment(this._d.to).valueOf();
  }

  backMonth(): void {
    const backTime = moment(this.monthOpt.original.time)
      .subtract(1, 'months')
      .valueOf();
    this.monthChange.emit({
      oldMonth: this.calSvc.multiFormat(this.monthOpt.original.time),
      newMonth: this.calSvc.multiFormat(backTime),
    });
    this.monthOpt = this.createMonth(backTime);
    this.slideClass = 'page-flip-backward';
    this.playDayDrop();
    setTimeout(() => { this.slideClass = ''; }, 500);
  }

  canBack(): boolean {
    if (!this._d.from || this._view !== 'days' || !this.monthOpt?.original) {
      return true;
    }
    return this.monthOpt.original.time > moment(this._d.from).valueOf();
  }

  monthOnSelect(month: number): void {
    const isForward = month > moment(this.monthOpt.original.time).month();
    this._view = 'days';
    const newMonth = moment(this.monthOpt.original.time).month(month).valueOf();
    this.monthChange.emit({
      oldMonth: this.calSvc.multiFormat(this.monthOpt.original.time),
      newMonth: this.calSvc.multiFormat(newMonth),
    });
    this.monthOpt = this.createMonth(newMonth);
    this.slideClass = isForward ? 'page-flip-forward' : 'page-flip-backward';
    this.playDayDrop();
    setTimeout(() => { this.slideClass = ''; }, 500);
  }

  onChanged($event: CalendarDay[]): void {
    if (this._d.pickMode === pickModes.SINGLE) {
      const date = this._handleType($event[0].time);
      this._onChanged(date);
      this.change.emit(date);
    } else if (this._d.pickMode === pickModes.RANGE) {
      if ($event[0] && $event[1]) {
        const rangeDate = {
          from: this._handleType($event[0].time),
          to: this._handleType($event[1].time),
        };
        this._onChanged(rangeDate);
        this.change.emit(rangeDate);
      }
    } else if (this._d.pickMode === pickModes.MULTI) {
      const dates = [];

      for (let i = 0; i < $event.length; i++) {
        if ($event[i] && $event[i].time) {
          dates.push(this._handleType($event[i].time));
        }
      }

      this._onChanged(dates);
      this.change.emit(dates);
    } else {
    }
  }

  swipeEvent($event: any): void {
    const isNext = $event.deltaX < 0;
    if (isNext && this.canNext()) {
      this.nextMonth();
    } else if (!isNext && this.canBack()) {
      this.backMonth();
    }
  }

  async onSwipedLeft($event: any) {
    if (this.agendaSvc.isModified) {
      const canGo = await this.checkBeforeNavigate();
      if (canGo) {
        if (this.canNext()) {
          this.nextMonth();
        }
      }
    } else {
      if (this.canNext()) {
        this.nextMonth();
      }
    }
  }

  async onSwipedRight($event: any) {
    if (this.agendaSvc.isModified) {
      const canGo = await this.checkBeforeNavigate();
      if (canGo) {
        if (this.canBack()) {
          this.backMonth();
        }
      }
    } else {
      if (this.canBack()) {
        this.backMonth();
      }
    }
  }

  _onChanged: Function = () => {};

  _onTouched: Function = () => {};

  _payloadToTimeNumber(value: CalendarComponentPayloadTypes): number {
    let date;
    if (this.type === 'string') {
      date = moment(value, this.format);
    } else {
      date = moment(value);
    }
    return date.valueOf();
  }

  _monthFormat(date: number): string {
    // @ts-ignore
    const f = moment(date).format(this._d.monthFormat.replace(/y/g, 'Y'));

    return format(date, 'MMMM yyyy', { locale: fr });
    //return f;
  }

  private initOpt(): void {
    if (this._options && typeof this._options.showToggleButtons === 'boolean') {
      this.showToggleButtons = this._options.showToggleButtons;
    }
    if (this._options && typeof this._options.showMonthPicker === 'boolean') {
      this.showMonthPicker = this._options.showMonthPicker;
      if (this._view !== 'days' && !this.showMonthPicker) {
        this._view = 'days';
      }
    }
    console.log('Init Opt');
    this._d = this.calSvc.safeOpt(this._options || {});
  }

  createMonth(date: number): CalendarMonth {
    const createMonthData = this.calSvc.createMonthsByPeriod(
      date,
      1,
      this._d
    )[0];
    this.createMonthEvent.emit(createMonthData);

    return createMonthData;
  }

  _createCalendarDay(value: CalendarComponentPayloadTypes): CalendarDay {
    return this.calSvc.createCalendarDay(
      this._payloadToTimeNumber(value),
      this._d
    );
  }

  _handleType(value: number): CalendarComponentPayloadTypes {
    const date = moment(value);
    if (this.type === 'string') {
      return date.format(this.format);
    } else if (this.type === 'js-date') {
      return date.toDate();
    } else if (this.type === 'moment') {
      return date;
    } else if (this.type === 'time') {
      return date.valueOf();
    } else if (this.type === 'object') {
      return date.toObject();
    }
    return date;
  }

  writeValue(obj: any): void {
    this._writeValue(obj);
    // Ne rien faire si obj est falsy ou un tableau vide (pas encore de sélection).
    // Cas critique : quand ngModel appelle writeValue([]) au démarrage alors que
    // pickMode est encore 'single', _createCalendarDay([]) renvoie un timestamp
    // invalide (année ~1900) → monthOpt corrompu → boutons de navigation cassés.
    const hasRealValue = obj && !(Array.isArray(obj) && obj.length === 0);
    if (hasRealValue) {
      const firstDate = this._calendarMonthValue[0];
      const t = firstDate?.time;
      // Guard supplémentaire : rejeter les timestamps invalides
      if (t && !isNaN(t)) {
        this.monthOpt = this.createMonth(t);
      } else {
        this.monthOpt = this.createMonth(new Date().getTime());
      }
    }
  }

  registerOnChange(fn: () => {}): void {
    this._onChanged = fn;
  }

  registerOnTouched(fn: () => {}): void {
    this._onTouched = fn;
  }

  _writeValue(value: any): void {
    if (!value) {
      this._calendarMonthValue = [{} as CalendarDay, {} as CalendarDay];
      return;
    }

    if (this._d.pickMode === 'single') {
      this._calendarMonthValue[0] = this._createCalendarDay(value);
    } else if (this._d.pickMode === 'range') {
      if (value.from) {
        this._calendarMonthValue[0] = value.from
          ? this._createCalendarDay(value.from)
          : ({} as CalendarDay);
      }
      if (value.to) {
        this._calendarMonthValue[1] = value.to
          ? this._createCalendarDay(value.to)
          : ({} as CalendarDay);
      }
    } else if (this._d.pickMode === 'multi') {
      if (Array.isArray(value)) {
        this._calendarMonthValue = value.map((e) => {
          return this._createCalendarDay(e);
        });
      } else {
        this._calendarMonthValue = [{} as CalendarDay, {} as CalendarDay];
      }
    } else {
    }
  }
}
