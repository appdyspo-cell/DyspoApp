# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start                  # Dev server (ionic serve, port 8101)
npm run build              # Production build → www/
npm test                   # Karma/Jasmine unit tests
npm run lint               # ESLint + Angular ESLint — currently broken (ESLint 7 vs @angular-eslint 17 incompatibility)

# Mobile builds (swaps capacitor config via configure.js, then syncs)
npm run ios-prod           # Production → iOS
npm run ios-stg            # Staging → iOS
npm run android-prod       # Production → Android
npm run android-stg        # Staging → Android
npm run web-prod           # Production → ionic serve
npm run web-stg            # Staging → ionic serve

# Deploy debug APK directly to connected Android phone (staging)
node scripts/deploy-phone.js   # builds android-stg, assembles debug APK, installs via adb

# npm install requires --legacy-peer-deps due to @angular-eslint/schematics peer conflict
npm install --legacy-peer-deps
npm uninstall <pkg> --legacy-peer-deps
```

## Releases (iOS + Android together)

Work happens on two machines (Mac for iOS, Windows PC with the Android keystore). iOS and Android **always ship the same version number** from the same code.

Current versionCode: **77** (v1.4.11) (updated by `npm run bump`). Always check Play Console for the last used versionCode before bumping — Play Console rejects codes already submitted even if unpublished.

1. `git pull` — get what was pushed from the other machine. `ios-prod` / `android-prod` run `scripts/check-sync.js` first and **refuse to build** if the branch is behind `origin`, or if iOS and Android versions differ (emergency bypass: `SKIP_SYNC_CHECK=1`).
2. `npm run bump` (or `-- minor`, `-- major`, `-- x.y.z`) — `scripts/bump-version.js` sets the same version in `android/prod/app/build.gradle` (versionName, versionCode +1), `ios/prod/App/App.xcodeproj/project.pbxproj` (MARKETING_VERSION, CURRENT_PROJECT_VERSION +1) and `package.json`. If the Play Console already used that versionCode: `npm run bump -- <same version> --android-code <last+1>`. Never edit these numbers by hand.
3. Commit + `git push` **before** building, so the other machine has it.
4. `npm run ios-prod` → Xcode → Product > Archive. `npm run android-prod` → Android Studio (`android/prod/`) → **Build > Generate Signed Bundle** → release; keystore `D:\DYSPO\keystores\dyspo-upload-key.jks`, alias `dyspo-upload`; upload `android/prod/app/release/app-release.aab`.

The settings page shows the installed version via `App.getInfo()` — nothing to update in the code.

Release scripts call `ng build` + `cap sync` directly (no global `ionic` CLI needed). iOS `pod install` needs `xcode-select -s /Applications/Xcode.app/Contents/Developer`.

## Architecture

**Stack**: Angular 20 + Ionic 8 + Capacitor 7, targeting iOS/Android/web. Firebase handles all backend (Auth, Firestore, Realtime DB, Storage, Functions, FCM).

**Key split**: Firestore pour toutes les données structurées (users, events, friends, dyspos, chat messages). Les messages de chat sont stockés dans `agenda_events/{uid}/messages_list` (Firestore), pas dans Realtime Database.

**Environment management**: `src/environments/environment.ts` (staging) / `environment.prod.ts` (production). Both are in `.gitignore` — never commit them. `configure.js` copies environment-specific Capacitor configs from `cap-configs/{platform}/` to `capacitor.config.ts`. Never manually edit `capacitor.config.ts` — use the npm scripts.

Key fields in environment files: `firebaseConfig`, `googleMapsApiKey`, `appCheckDebugToken` (unused while App Check is removed — see Important Constraints).

## Service Layer

All services use `providedIn: 'root'` and are initialized after login via `initService(uid)`. `app.component.ts` orchestrates this chain on auth state change: `UserService → FriendsService → AgendaService → ChatService → NotificationService`. On logout, `killAllServices()` cancels all Firestore listeners and clears local state.

| Service | Responsibility |
|---|---|
| `AuthService` | Firebase Auth (login, register, logout, delete) |
| `UserService` | Current user profile, Firestore `users/{uid}` subscription |
| `FriendsService` | Friend list with BehaviorSubject (`friends$`), friend groups, device contacts |
| `AgendaService` | Event CRUD, recurrence, Dyspo status, invite logic |
| `ChatService` | Group chat, messages Firestore (`agenda_events/{uid}/messages_list`), pagination |
| `NotificationService` | FCM, local notifications, notification routing |
| `MediaService` | Camera/gallery, Firebase Storage uploads. `saveToGallery()` uses `Filesystem` (write to cache) + `Share` (system share sheet) — **not** `@capacitor-community/media` (removed, see constraints) |
| `CalendarService` | Export events to Google Calendar (URL), native iOS calendar sheet (`@ebarooni/capacitor-calendar` — iOS only), or ICS file (Android/web fallback); includes event description, location, and `dyspo://event/<uid>` deep link |
| `UtilsService` | Toast/Alert/Loading UI, Firebase error → French message mapping |
| `LoggerService` | Debug logging, error submission to Firestore |

**Reactive state**: Services expose BehaviorSubjects (e.g. `FriendsService.friends$`, `friendGroups$`). Components must **subscribe** to these Observables — never read the backing arrays synchronously in `ngOnInit`, as Firestore data may not have arrived yet. Firestore `onSnapshot` callbacks may run outside the Angular zone in `@angular/fire` v20 — call `ChangeDetectorRef.detectChanges()` after mutating component state from a subscription if the view doesn't update.

**AgendaService** sets up four persistent `onSnapshot` listeners in `initService()`: `eventsOnSnapshotCancel` (own events via `members_uid`), `eventInvitationsOnSnapshotCancel` (pending invites via `members_invited_uid`), `dysposOnSnapshotCancel` (daily availability), `holidaysOnSnapshotCancel` (global holidays). All are cancelled in `unsubscribeAllAfterLogoutEvent()`.

## Routing

Tab-based shell at `/tabs` with child routes: `agenda/:dataMode`, `friends`, `chat`, `profile`. All pages are lazy-loaded modules. Deep links use route state (via `router.getCurrentNavigation()?.extras.state`) rather than URL params for complex objects like `AgendaEvent`.

## Key Data Models (`src/app/models/models.ts`)

- **`AgendaEvent`**: Central model. Date storage is deliberately redundant — `startISO`/`endISO` hold the actual datetime (with hours/minutes), `start_date_ts`/`end_date_ts` are normalized to day boundaries (00:00:00 / 23:59:59.999) for Firestore range queries, and `ref_start_ISO`/`ref_end_ISO` are the YYYY-MM-DD strings used for calendar dot rendering. Always populate all three sets when creating or updating events.
- **`Friend`**: Extends `AppUser` with `friend_status`. `FRIEND` = mutual, `SUGGESTED` = invitation received, `INVITED` = invitation sent, `NOFRIEND` = no relation. `PENDING` is defined but unused. Friend data (name, avatar) is nested under `userData: AppUser` — access as `friend.userData?.firstname`, not top-level fields.
- **`UserDyspoStatus`**: Availability enum (`DYSPO | NODYSPO | DYSPOWITHKIDS | UNDEFINED`) stored at `agenda_dyspos/{uid}/dyspo_list/{date_key}`.
- **`AppUser`**: Full user profile with `appSettings` (notification/privacy prefs), stored at `users/{uid}`.

## Pages & Components

**Create-event** (`src/app/pages/agenda/create-event/`) handles both create and edit via the route segment `new` vs `edit`. In `new` mode it generates a UID as `agev_${Date.now()}` and reads `tsDate` from router state. In `edit` mode it loads the full `AgendaEvent` from router state. Includes Google Places autocomplete (debounced 300ms) for location.

**AgendaEventInfoComponent** (shared, opened as modal) is the primary action surface for events: edit, quit, accept/decline invitation, open chat, view member conflicts, and add to device calendar. `isInvitation: boolean` controls which actions are shown.

**Shared components** live in `src/app/components/` and are declared/exported by `src/app/modules/shared/shared.module.ts`: `AgendaEventInfoComponent`, `AgendaEventMiniComponent`, `FriendsSelectorComponent`, `FriendProfileComponent`, `StatusPickerComponent`, `HelperComponent`, and others. Feature modules import `SharedModule` to access these — they are not re-exported from `CoreModule`.

**Calendar** (`src/app/calendar/`) is a local component library (not an npm package). `CalendarComponent` (`ion-calendar`) wraps `MonthComponent` (`ion-calendar-month`). Orange event dots are driven by `[eventDates]="calendarEventDates"` — a `Set<string>` of `YYYY-MM-DD` strings built in `agenda.page.ts:buildCalendarEventDates()` from `agendaEvents` and passed through `CalendarComponent` → `MonthComponent`, where `hasEventOn(time)` does a `Set.has()` lookup. Do not use `day.isEvent` mutation for this — it is unreliable across change detection cycles.

## Firestore Indexes

Several queries require composite indexes created manually in each Firebase project:

- `agenda_events`: `members_uid` (Arrays) + `start_date_ts` (Ascending) — used by the friends-selector participant availability check
- When an index is missing, Firebase logs an error with a direct Console link to create it

## Deep Links (`dyspo://event/<uid>`)

The `dyspo://` custom URL scheme lets external links open the app at a specific event. Registration:
- **Android**: intent filter in `android/prod/app/src/main/AndroidManifest.xml` and `android/stg/...`
- **iOS**: `CFBundleURLTypes` entry in `ios/prod/App/App/Info.plist` and `ios/stg/...`

The link written into the phone calendar note is `https://dyspo-2bb43.web.app/event/<uid>` (`public/event/index.html` on Firebase Hosting), which redirects to `dyspo://event/<uid>`.

Runtime flow: `app.component.ts` listens to `appUrlOpen` and also reads `App.getLaunchUrl()` (cold start), stores the UID in `AgendaService.pendingDeepLinkEventUid`, and calls `openPendingDeepLink()` right away if a user is logged in, otherwise after service init on login. `openPendingDeepLink()` uses `AgendaService.getEventByUid()` (loaded events/invitations first, then a direct Firestore read, so it works before the snapshots arrive) and opens `AgendaEventInfoComponent` as a modal over whatever page is shown.

## Safe Area (Android 15 Edge-to-Edge)

Android 15 enforces edge-to-edge display. Use `env(safe-area-inset-bottom)` at the **footer/container level**, not on individual toolbar paddings. The global rules in `src/global.scss` cover standard `ion-toolbar` / `ion-tab-bar` / `ion-content` cases. Per-component fixes are needed for:
- Custom footers without `ion-toolbar` child — add `padding-bottom: env(safe-area-inset-bottom)` to the footer container
- Chat input: handled on `.wa-footer` background container, not `ion-toolbar --padding-bottom`
- Non-standard footer padding: use `max(Xpx, env(safe-area-inset-bottom))` to keep a minimum padding

## Important Constraints

- **Recurrence** is capped at 1 year maximum to limit Firestore writes (enforced in `AgendaService.saveOrUpdateEvent`).
- **Dyspo batch writes** split at 490 operations per batch (Firestore hard limit is 500).
- **Firestore `added` vs `modified`**: when a user accepts an event invitation, their UID moves from `members_invited_uid` to `members_uid`, so the event appears as `added` (not `modified`) in the `queryAgendaEvents` listener. The `acceptEventInvitation()` method also immediately pushes the event to the local `agendaEvents` array before Firestore responds, so the calendar updates without waiting for the snapshot.
- **`@capacitor-community/media` is removed** — Google Play rejected the app because `READ_MEDIA_IMAGES`/`READ_MEDIA_VIDEO` permissions were flagged as not core to the app's purpose. The plugin also cannot be stripped via `tools:node="remove"` in the manifest (Play's APK analyzer scans embedded AAR manifests). Do not re-add this plugin. Use `@capacitor/filesystem` + `@capacitor/share` for saving images instead.
- **Android manifest — storage/media permissions must be fully removed** — `@capacitor/camera` v7 declares `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` via `@Permission` annotations. On Android 13+, Google Play's static analyzer treats these as equivalent to `READ_MEDIA_IMAGES`/`READ_MEDIA_VIDEO` and rejects the app. The `AndroidManifest.xml` (prod and stg) uses `tools:node="remove"` to strip all five permissions: `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`. Do not add any of these back — the app uses exclusively the Android Photo Picker (no permissions required on Android 11+).
- **`proguard-android.txt` is no longer supported** by Android Gradle Plugin 8+. Always use `getDefaultProguardFile('proguard-android-optimize.txt')` in `build.gradle` files. A `postinstall` script (`scripts/fix-proguard.js`) patches Capacitor plugin `build.gradle` files in `node_modules` automatically — re-run `npm install` or `node scripts/fix-proguard.js` if adding new Android plugins.
- **`Contacts.requestPermissions()`** must always be wrapped in a `platform.is('ios') || platform.is('android')` check before calling — the Capacitor web implementation throws `Not implemented on web` which propagates to Angular's error handler even inside try/catch via Zone.js.
- **iOS UIScene lifecycle is mandatory** — apps built with the iOS 27 SDK (Xcode 27+) are killed at launch on iOS 27 unless they adopt UIScene (crash in `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`). Capacitor 7 does not provide it, so `ios/{prod,stg}/App/App/SceneDelegate.swift` plus a `UIApplicationSceneManifest` entry in each `Info.plist` were added by hand. Incoming URLs now arrive in `SceneDelegate` and are forwarded to `ApplicationDelegateProxy` so `appUrlOpen` keeps working. Do not remove them, and re-check them after any `npx cap add ios` or Capacitor upgrade.
- **Never call `Browser.open()` directly — use `UtilsService.openUrl(url)`.** With UIScene, Capacitor 7's `bridge.presentVC()` (used by `@capacitor/browser` in fullscreen style) presents from a new `UIWindow` that has no `windowScene`, so iOS never shows it and nothing opens. `openUrl()` passes `presentationStyle: 'popover'` on iOS, which presents from the bridge view controller instead (full screen on iPhone).
- **`@angular/fire` v20 injection context warnings** — Firebase APIs (`getDoc`, `onSnapshot`, etc.) called inside Firestore snapshot callbacks run outside Angular's injection context. These appear as `console.warn` in `angular-fire.mjs`. They don't crash the app but indicate calls should be wrapped with `runInInjectionContext` or moved to service constructors. This is a known systemic issue — do not silence the warnings by patching `angular-fire.mjs`.
- **Firebase App Check is removed** (v1.4.2, commit `bf28aa6`): its initialisation caused a native crash that blocked installs from the Play Store. `provideAppCheck()` is gone from `app.module.ts`, but the `@capacitor-firebase/app-check` package is still in `package.json` (and therefore still linked natively). Do not re-enable it without testing a Play Store install first; it was meant to come back in a later version, in monitoring mode before enforcing. `minSdkVersion` is still **24** (Play Integrity requirement) — it could go back to 23 while App Check is absent.
- **`npm run lint` is currently broken** — ESLint 7.32 is installed but `@angular-eslint` 17.5 requires ESLint 8+. This is a pre-existing incompatibility; `npm run build` succeeds and is the reliable correctness check.

## i18n

`ngx-translate` with HTTP loader. Default language: French. Translation files in `src/assets/i18n/`. UI strings are predominantly hardcoded in French rather than using translation keys — use French for any new user-facing text.
