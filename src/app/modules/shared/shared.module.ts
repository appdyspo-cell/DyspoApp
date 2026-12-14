import { NgModule, NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FriendsSelectorComponent } from 'src/app/components/friends/friends-selector.component';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { PictureComponent } from 'src/app/components/picture/picture.component';
import { AgendaEventMiniComponent } from 'src/app/components/agenda-event-mini/agenda-event-mini.component';
import { AgendaEventInfoComponent } from 'src/app/components/agenda-event-info/agenda-event-info.component';
import { LazyLoadImageModule } from 'ng-lazyload-image';
import { ChatMenuComponent } from 'src/app/components/chat-menu/chat-menu.component';

import { DyspoViewerComponent } from 'src/app/components/dyspo-viewer/dyspo-viewer.component';
import { AttachmentPreviewComponent } from 'src/app/components/attachment-preview/attachment-preview.component';

import { NgxPanZoomModule } from 'ngx-panzoom';
import { ReportComponent } from 'src/app/components/report/report.component';

import { AlphabetScrollComponent } from 'src/app/components/alphabet-scroll/alphabet-scroll.component';
import { HelperComponent } from 'src/app/components/helper/helper.component';
import { ConfirmModalComponent } from 'src/app/components/confirm-modal/confirm-modal.component';
import { ChoiceModalComponent } from 'src/app/components/choice-modal/choice-modal.component';
import { FriendProfileComponent } from 'src/app/components/friend-profile/friend-profile.component';
import { StatusPickerComponent } from 'src/app/calendar/components/status-picker.component';
import { WeekendSuggestionComponent } from 'src/app/components/weekend-suggestion/weekend-suggestion.component';
import { SharedEventComponent } from 'src/app/components/shared-event/shared-event.component';

@NgModule({
  declarations: [
    FriendsSelectorComponent,
    PictureComponent,
    AgendaEventMiniComponent,
    AgendaEventInfoComponent,
    ChatMenuComponent,
    DyspoViewerComponent,
    AttachmentPreviewComponent,
    ReportComponent,
    AlphabetScrollComponent,
    HelperComponent,
    ChoiceModalComponent,
    ConfirmModalComponent,
    FriendProfileComponent,
    StatusPickerComponent,
    WeekendSuggestionComponent,
    SharedEventComponent,
  ],
  imports: [
    CommonModule,
    IonicModule,
    FormsModule,
    LazyLoadImageModule,
    NgxPanZoomModule,
  ],
  exports: [
    FriendsSelectorComponent,
    PictureComponent,
    AgendaEventMiniComponent,
    ChatMenuComponent,
    AgendaEventInfoComponent,
    DyspoViewerComponent,
    AttachmentPreviewComponent,
    ReportComponent,
    AlphabetScrollComponent,
    HelperComponent,
    ChoiceModalComponent,
    ConfirmModalComponent,
    FriendProfileComponent,
    StatusPickerComponent,
    WeekendSuggestionComponent,
    SharedEventComponent,
  ],
  schemas: [NO_ERRORS_SCHEMA],
})
export class SharedModule {}
