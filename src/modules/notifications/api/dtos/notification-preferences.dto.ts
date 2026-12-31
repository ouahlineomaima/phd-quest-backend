import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsOptional,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import type { NoticePreferences } from '../../persistence/interfaces/notification.interface';
export class NotificationPreferencesDto {
  @IsOptional() @IsObject() reminderSound?: NoticePreferences['reminderSound'];
  @IsOptional() @IsObject() celebrations?: NoticePreferences['celebrations'];
  @IsOptional() @IsBoolean() desktopDetails?: boolean;
  @IsOptional() @IsObject() notificationQuiet?: NoticePreferences['notificationQuiet'];
  @IsInt() @Min(0) version!: number;
  @IsObject() categories!: NoticePreferences['categories'];
  @IsObject() reminders!: NoticePreferences['reminders'];
  @IsInt() @Min(15) @Max(1440) leadMinutes!: number;
  @IsInt() @Min(0) @Max(23) dailyHour!: number;
  @IsInt() @Min(0) @Max(23) quietStart!: number;
  @IsInt() @Min(0) @Max(23) quietEnd!: number;
  @IsOptional() @IsObject() reminderSettings?: NoticePreferences['reminderSettings'];
}
export class MapAppearanceDto {
  @IsInt() @Min(0) version!: number;
  @IsIn(['fantasy-game', 'anime-adventure', 'normal']) appearance!:
    'fantasy-game' | 'anime-adventure' | 'normal';
}
export class ResetNotificationsDto {
  @IsInt() @Min(0) version!: number;
  @IsIn(['notifications', 'reminders']) scope!: 'notifications' | 'reminders';
  @IsOptional() @IsString() @Length(1, 100) timezone?: string;
}
export class PushSubscriptionDto {
  @IsString() @Length(1, 2048) endpoint!: string;
  @Matches(/^[a-zA-Z0-9_-]{20,100}$/) deviceId!: string;
  @Matches(/^[a-zA-Z0-9_-]{87}$/) p256dh!: string;
  @Matches(/^[a-zA-Z0-9_-]{22}$/) auth!: string;
}
export class PushRemovalDto {
  @Matches(/^[a-zA-Z0-9_-]{20,100}$/) deviceId!: string;
}
