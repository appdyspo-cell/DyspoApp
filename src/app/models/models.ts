export interface AppUser {
  email?: string;
  uid: string;
  firstname?: string;
  lastname?: string;
  gender?: string;
  phoneNumber?: string;
  avatarPath?: string;
  appSettings?: AppSettings;
  status?: UserStatus;
  dyspoStatus: UserDyspoStatus;
  last_connexion_ms?: number;
  last_connexion_ISO?: string;
  firstConnexion?: boolean;
  notificationToken?: string;
  isConnected?: boolean;
  friendListUid?: string;
  tagline?: string;
  avg_rates?: number;
  nb_rates?: number;
  created_at_ms?: number;
  is_phoneVerified?: boolean;
  is_my_friend?: boolean;
  geo_zone?: string;
  with_kids?: boolean;
  custody_schedule?: boolean[];
  dyspo_ref_monday_ms?: number;
  // Parrainage (écrits par les fonctions serveur uniquement)
  /** Code personnel du lien https://hello.dyspo.app/i/<code> */
  referral_code?: string;
  /** uid du parrain */
  referred_by?: string;
  /** Le parrainage compte (filleul actif : un événement ou un autre ami) */
  referral_validated?: boolean;
  /** Nombre de filleuls validés */
  referral_count?: number;
  dyspo_fill_end_date_ms?: number;
}

export interface AppDeviceContact {
  uid: string | undefined;
  display: string;
  phone_number: string;
  is_member: boolean | undefined;
  is_my_friend: boolean | undefined;
  initials: string | undefined;
  avatar: string | undefined;
  contactId: string;
}

export interface Friend extends AppUser {
  sinceDate?: number;
  requestDate?: number;
  friend_status?: FriendStatus;
  friend_uid?: string;
  commonFriendsCount?: number;

  userData?: AppUser;
}

export interface AppUserWithEvents extends AppUser {
  agendaEvents?: AgendaEvent[];
}

export interface FriendGroup {
  uid: string;
  label: string;
  avatarPath?: string;
  sinceDate?: number;
  status: FriendGroupStatus;
  admin_uid: string;
  members_uid: string[];
  checked_friends?: CheckedFriends[];
}

export interface CheckedFriends {
  friend: any;
  isChecked: boolean;
  isCheckedPending: boolean;
  disable: boolean;
  dyspo?: UserDyspoStatus;
  agendaEvents: AgendaEvent[];
}

export interface AppSettings {
  receiveEmail: boolean;
  receiveNotification: boolean;
  friendInvitation: boolean;
  eventInvitation: boolean;
  actualiteDyspo: boolean;
  shareAgenda: boolean;
  /** Notification du jeudi « amis dyspo ce week-end » (absent = activé) */
  weekendSuggestion?: boolean;
}

export interface Chatroom {
  uid?: string;
  description?: string;
  count: number;
  lastMessageRead?: string;
  //lastMessage: string;
  startMessageId: number;
  nextMessageId: number;
  quit_chatroom_at?: number;
  isArchived?: boolean;
  isNotifications: boolean;
}

export interface AgendaEvent {
  title?: string;
  description?: string;
  startISO: string;
  endISO: string;
  uid?: string;
  status: AgendaEventStatus;
  type: AgendaEventType;
  start_date_formatted?: string;
  start_time_formatted?: string;
  end_date_formatted?: string;
  end_time_formatted?: string;
  place_id?: string;
  place_description?: string;
  avatar?: string;
  members_uid: string[];
  members_invited_uid: string[];
  admin_uid: string;
  all_can_edit: boolean;
  all_can_see_title: boolean;
  /** Tous les participants peuvent partager le lien (l'admin et les éditeurs le peuvent toujours) */
  share_allowed?: boolean;
  /** Code du lien de partage https://hello.dyspo.app/e/<code> (absent = pas encore de lien) */
  share_token?: string;

  // day: number;
  // month: number;
  // year: number;
  start_date_ts: number;
  end_date_ts: number;
  start_date_day_of_year: number;
  end_date_day_of_year: number;
  start_date_year: number;
  end_date_year: number;
  last_message?: ChatMessage;
  is_multi: boolean;
  recurrence: AgendaEventRecurrence;
  recurrence_nb: string;
  recurrence_end_ISO?: string;
  parent_agenda_event_uid?: string;
  ref_start_ISO?: string;
  ref_end_ISO?: string;
  [member_uid: string]:
    | string
    | number
    | undefined
    | string[]
    | boolean
    | ChatMessage
    | Chatroom;
}

/** agenda_events/{uid}/join_requests/{uid} : demande de participation via le lien de partage */
export interface JoinRequest {
  uid: string;
  firstname: string;
  avatarPath: string;
  created_ms: number;
}

export interface UserAgendaEventsByDay {
  uid: string;
  agendaEvents: AgendaEvent[];
  sameDayEvents?: AgendaEvent[];
  // day: number;
  // month: number;
  // year: number;
}

export interface FriendDyspo {
  friend_uid: string;
  friend_dyspo: UserDyspoStatus;
  dyspo_date_ISO: string;
}

export interface CrudFBAction {
  MODIFIED: 'MODIFIED';
  ADDDED: 'ADDED';
  REMOVED: 'REMOVED';
}

export interface AgendaDyspoItem {
  uid?: string;
  time: number;
  userDyspo: UserDyspoStatus;
  day: number;
  month: number;
  year: number;
}

export interface AgendaEventForm {
  title: string;
  startISO: string;
  endISO: string;
  agendaEvent_uid?: string;
  status: AgendaEventStatus;
  isKids: boolean;
}

export interface DBUser {
  firstname: string;
  lastname: string;
  avatar: string;
  chatIds?: string[];
}

export interface Notif {
  id?: string;
  user_id: string;
  title: string;
  message: string;
  subject: string;
  data?: any;
  avatarPath?: string;
  create_at_ms: number;
  create_at_ISO: string;
  status: string;
}

export interface ChatMessage {
  uid: string;
  sender: string;
  time: string;
  time_ms: number;
  message?: string;
  image?: string;
  video?: string;
  map?: string;
  read_by: string[];
  date_ISO: string;
  deleted_by: string[];
  is_deleted?: boolean;
  likes?: string[];
}

export interface WarnReport {
  uid: string;
  date_ms: number;
  date_ISO: string;
  date_formatted?: string;
  from_user_id: string;
  from_user_data?: AppUser;
  report_text: string;
  report_type: ReportType;
}

export interface WarnReportUser extends WarnReport {
  report_user_data?: AppUser;
  report_user_id: string;
  result_user_status?: string;
  report_type: ReportType.USER;
}

export interface WarnReportMsg extends WarnReport {
  msg_uid: string;
  msg_sender_uid: string;
  msg_sender_data?: AppUser;
  agenda_event_uid: string;
  status: WarnReportMsgStatus;
  result_user_status?: string;
  result_msg_status?: string;
  report_type: ReportType.MSG;
}

export interface WarnReportGroup extends WarnReport {
  agenda_event_uid: string;
  last_five_messages: string[];
  members_uid: string[];
  status: WarnReportGroupStatus;
  result_user_status?: string;
  result_group_status?: string;
  report_type: ReportType.GROUP;
}

export interface HolidaysEvent {
  uid: string;
  start_date_formatted?: string;
  start_date_ISO: string;
  start_date_ts: number;
  end_date_ISO: string;
  end_date_formatted?: string;
  end_date_ts: number;
  geo_zone: string;
}

export enum ReportType {
  USER = 'USER',
  GROUP = 'GROUP',
  MSG = 'MSG',
}

export enum DiscussionType {
  ARCHIVE = 'ARCHIVE',
  ACTIVE = 'ACTIVE',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  DELETED = 'DELETED',
  BANNED = 'BANNED',
}

export enum UserDyspoStatus {
  DYSPO = 'DYSPO',
  DYSPOWITHKIDS = 'DYSPOWITHKIDS',
  NODYSPO = 'NODYSPO',
  UNDEFINED = 'UNDEFINED',
}

export enum AgendaEventStatus {
  ACTIVE = 'ACTIVE',
  DELETED = 'DELETED',
}

export enum AgendaEventType {
  KIDS = 'KIDS',
  NOKIDS = 'NOKIDS',
  FREE = 'FREE',
  SOLO = 'SOLO',
}

export enum AgendaEventRecurrence {
  ONE = 'ONE',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
}

export enum FriendStatus {
  FRIEND = 'FRIEND',
  PENDING = 'PENDING',
  INVITED = 'INVITED',
  SUGGESTED = 'SUGGESTED',
  NOFRIEND = 'NOFRIEND',
}

export enum FriendGroupStatus {
  ACTIVE = 'ACTIVE',
  DELETED = 'DELETED',
}

export enum NotifSubject {
  MESSAGE = 'MESSAGE',
  INVITE = 'INVITE',
  AGENDA_EVENT = 'AGENDA_EVENT',
  /** Suggestion du jeudi : amis dyspo comme moi le week-end (fonction weekendSuggestions) */
  WEEKEND = 'WEEKEND',
  /** Quelqu'un demande à participer via le lien de partage */
  JOIN_REQUEST = 'JOIN_REQUEST',
  /** Un filleul s'est inscrit ou son parrainage est validé (fonctions claimReferral / validateReferral) */
  REFERRAL = 'REFERRAL',
}

export enum WarnReportMsgStatus {
  CREATED = 'CREATED',
  ARCHIVED = 'ARCHIVED',
  USER_BANNED = 'USER_BANNED',
  MSG_REMOVED = 'MSG_REMOVED',
}

export enum WarnReportGroupStatus {
  CREATED = 'CREATED',
  ARCHIVED = 'ARCHIVED',
  USERS_BANNED = 'USERS_BANNED',
  GROUP_REMOVED = 'GROUP_REMOVED',
}

export enum ShowHelper {
  DASHBOARD = 'DASHBOARD',
  FRIENDS = 'FRIENDS',
  AGENDA = 'AGENDA',
  CHATS = 'CHATS',
  PROFILE = 'PROFILE',
  SETTINGS = 'SETTINGS',
  CREATE_EVENT = 'CREATE_EVENT',
  GROUP_CHAT = 'GROUP_CHAT',
}
