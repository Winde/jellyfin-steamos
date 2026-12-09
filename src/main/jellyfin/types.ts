/** The subset of Jellyfin DTOs this client reads. Loose by design: servers differ. */

export interface UserData {
  PlaybackPositionTicks?: number
  PlayedPercentage?: number
  PlayCount?: number
  IsFavorite?: boolean
  Played?: boolean
  UnplayedItemCount?: number
  LastPlayedDate?: string
}

export interface MediaStream {
  Type?: 'Video' | 'Audio' | 'Subtitle' | 'EmbeddedImage' | 'Data' | 'Lyric'
  Index?: number
  Codec?: string
  Language?: string
  DisplayTitle?: string
  Title?: string
  Channels?: number
  Width?: number
  Height?: number
  BitRate?: number
  IsDefault?: boolean
  IsForced?: boolean
  IsExternal?: boolean
  IsTextSubtitleStream?: boolean
  DeliveryUrl?: string
  DeliveryMethod?: string
  SupportsExternalStream?: boolean
  VideoRangeType?: string
}

export interface MediaSource {
  Id?: string
  Name?: string
  Container?: string
  Protocol?: string
  SupportsDirectPlay?: boolean
  SupportsDirectStream?: boolean
  SupportsTranscoding?: boolean
  TranscodingUrl?: string
  TranscodingContainer?: string
  TranscodingSubProtocol?: string
  MediaStreams?: MediaStream[]
  DefaultAudioStreamIndex?: number
  DefaultSubtitleStreamIndex?: number
  RunTimeTicks?: number
  Bitrate?: number
}

export interface BaseItem {
  Id?: string
  Name?: string
  Type?: string
  CollectionType?: string | null
  ServerId?: string
  SeriesId?: string
  SeriesName?: string
  SeasonId?: string
  SeasonName?: string
  IndexNumber?: number
  ParentIndexNumber?: number
  PremiereDate?: string
  RunTimeTicks?: number
  ProductionYear?: number
  OfficialRating?: string
  CommunityRating?: number
  Overview?: string
  Taglines?: string[]
  Genres?: string[]
  ImageTags?: Record<string, string>
  BackdropImageTags?: string[]
  ParentBackdropItemId?: string
  ParentBackdropImageTags?: string[]
  ParentThumbItemId?: string
  ParentThumbImageTag?: string
  ParentPrimaryImageItemId?: string
  ParentPrimaryImageTag?: string
  SeriesPrimaryImageTag?: string
  UserData?: UserData
  ChildCount?: number
  RecursiveItemCount?: number
  MediaSources?: MediaSource[]
  MediaStreams?: MediaStream[]
  People?: { Id?: string; Name?: string; Role?: string; Type?: string; PrimaryImageTag?: string }[]
  ProviderIds?: Record<string, string>
  /** Trailer links the server's metadata providers attached to the item. */
  RemoteTrailers?: { Url?: string; Name?: string }[]
  IsFolder?: boolean
  LocationType?: string
  /** The current account may delete this item and its files. */
  CanDelete?: boolean
}

export interface QueryResult<T = BaseItem> {
  Items?: T[]
  TotalRecordCount?: number
  StartIndex?: number
}

export interface AuthenticationResult {
  User?: {
    Id?: string
    Name?: string
    ServerId?: string
    ServerName?: string
    Policy?: {
      IsAdministrator?: boolean
      EnableSubtitleManagement?: boolean
    }
    PrimaryImageTag?: string
  }
  AccessToken?: string
  ServerId?: string
}

/** A user as `GET /Users/Public` describes one to a login screen. */
export interface PublicUserDto {
  Id?: string
  Name?: string
  PrimaryImageTag?: string | null
  /** Older servers only; current ones no longer send it. */
  HasPassword?: boolean | null
  LastLoginDate?: string | null
  LastActivityDate?: string | null
}

export interface PublicSystemInfo {
  LocalAddress?: string
  ServerName?: string
  Version?: string
  ProductName?: string
  OperatingSystem?: string
  Id?: string
  StartupWizardCompleted?: boolean
}

export interface QuickConnectResult {
  Authenticated?: boolean
  Secret?: string
  Code?: string
  DeviceId?: string
  DeviceName?: string
  AppName?: string
  AppVersion?: string
  DateAdded?: string
}

export interface PlaybackInfoResponse {
  MediaSources?: MediaSource[]
  PlaySessionId?: string
  ErrorCode?: string | null
}

export interface SessionUser {
  Id?: string
  Name?: string
  ServerId?: string
  ServerName?: string
  PrimaryImageTag?: string | null
  Policy?: {
    IsAdministrator?: boolean
    /** Jellyfin 10.9+: this account may attach subtitles from providers. */
    EnableSubtitleManagement?: boolean
    EnableAllFolders?: boolean
    EnabledFolders?: string[]
    MaxParentalRating?: number | null
  }
}

export interface MediaSegment {
  Id?: string
  ItemId?: string
  Type?: 'Intro' | 'Outro' | 'Commercial' | 'Preview' | 'Recap' | 'Unknown'
  StartTicks?: number
  EndTicks?: number
}

/** The subset of `/Plugins` this client reads. */
export interface PluginInfo {
  Id?: string
  Name?: string
  Description?: string
  Status?: string
  Version?: string
}

/** One result from `/Items/{id}/RemoteSearch/Subtitles/{language}`. */
export interface RemoteSubtitleInfo {
  Id?: string
  Name?: string
  ProviderName?: string
  ThreeLetterISOLanguageName?: string
  Format?: string
  Author?: string
  Comment?: string
  DateCreated?: string
  CommunityRating?: number
  DownloadCount?: number
  IsHashMatch?: boolean
  AiTranslated?: boolean
  MachineTranslated?: boolean
  Forced?: boolean
  HearingImpaired?: boolean
}

/** One result from `/Items/RemoteSearch/{Movie|Series}`. */
export interface RemoteSearchResult {
  Name?: string
  ProviderIds?: Record<string, string>
  ProductionYear?: number
  PremiereDate?: string
  /** Usually an absolute provider URL (TMDb, TVDB) the renderer can load. */
  ImageUrl?: string
  SearchProviderName?: string
  Overview?: string
}
