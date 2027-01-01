import { Type } from 'class-transformer';
import {
  IsString,
  IsIn,
  IsInt,
  Min,
  Max,
  MaxLength,
  Matches,
  ValidateIf,
  IsISO8601,
  IsArray,
  ArrayMaxSize,
  IsOptional,
  IsBoolean,
  ArrayMinSize,
} from 'class-validator';
import { METRICS } from '../../persistence/enums/social.enums';
import type { SocialMetric } from '../../persistence/enums/social.enums';
export class SocialPage {
  @ValidateIf((_o, v) => v !== undefined) @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
  @ValidateIf((_o, v) => v !== undefined) @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize =
    20;
  @ValidateIf((_o, v) => v !== undefined) @IsString() @MaxLength(100) search?: string;
}
export class FriendsQuery extends SocialPage {
  @IsIn(['friends', 'incoming', 'outgoing']) list: 'friends' | 'incoming' | 'outgoing' = 'friends';
}
export class DiscoveryDto {
  @IsIn(['email', 'code']) by!: 'email' | 'code';
  @IsString() @MaxLength(254) @Matches(/\S/) value!: string;
}
export class FriendRequestDto extends DiscoveryDto {}
export class VersionDto {
  @IsOptional() @IsBoolean() acceptHighStakes?: boolean;
  @IsInt() @Min(1) version!: number;
}
export class CompetitionDto {
  @IsOptional() @IsIn(['classic', 'high-stakes']) mode?: 'classic' | 'high-stakes';
  @IsOptional()
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  rewards?: number[];
  @IsOptional() @IsBoolean() lastPlacePenalty?: boolean;
  @IsOptional() @IsBoolean() acceptHighStakes?: boolean;
  @IsString() @MaxLength(160) @Matches(/\S/) title!: string;
  @ValidateIf((_o, v) => v !== undefined) @IsString() @MaxLength(2000) description = '';
  @IsIn(['race', 'challenge']) type!: 'race' | 'challenge';
  @IsIn(METRICS) metric!: SocialMetric;
  @ValidateIf((_o, v) => v !== undefined) @IsInt() @Min(1) @Max(1000000000) target?: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate!: string;
  @IsString() @MaxLength(100) timezone!: string;
}
export class EditCompetitionDto extends CompetitionDto {
  @IsInt() @Min(1) version!: number;
}
export class CompetitionQuery extends SocialPage {
  @IsIn(['active', 'upcoming', 'invitations', 'history']) list:
    'active' | 'upcoming' | 'invitations' | 'history' = 'active';
}
export class InviteDto extends VersionDto {
  @Matches(/^[a-f0-9]{24}$/) userId!: string;
}
export class LeaderboardQuery extends SocialPage {
  @IsIn(['weekly', 'monthly', 'all']) period: 'weekly' | 'monthly' | 'all' = 'weekly';
  @IsIn(METRICS) metric: SocialMetric = 'xp';
}
export class NotificationQuery extends SocialPage {
  @IsIn(['all', 'social', 'readiness', 'milestones', 'reminders']) category = 'all';
  @IsIn(['all', 'unread']) status: 'all' | 'unread' = 'all';
  @ValidateIf((_o, v) => v !== undefined)
  @IsISO8601({ strict: true })
  @MaxLength(40)
  victorySince?: string;
}
export class NotificationActionDto extends VersionDto {
  @IsIn(['accept', 'decline', 'cancel']) action!: 'accept' | 'decline' | 'cancel';
}
export class ReadNotificationDto {
  @IsIn(['read', 'unread']) state!: 'read' | 'unread';
}
export class VictoryClaimDto {
  @IsISO8601({ strict: true }) @MaxLength(40) since!: string;
}
export class PresentationClaimDto {
  @IsArray() @ArrayMaxSize(20) @Matches(/^[a-f0-9]{64}$/, { each: true }) ids!: string[];
  @IsISO8601({ strict: true }) @MaxLength(40) since!: string;
}
