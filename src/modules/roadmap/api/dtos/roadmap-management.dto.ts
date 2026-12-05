import { Equals, IsDefined, IsInt, IsObject, IsString, Matches, Min } from 'class-validator';
export class RoadmapCommandDto {
  @IsInt() @Min(0) revision!: number;
  @IsDefined() @IsObject() command!: unknown;
}
export class ConfirmRoadmapCommandDto extends RoadmapCommandDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) digest!: string;
  @Equals('DELETE') confirmation!: 'DELETE';
}
export class RoadmapMigrationDto {
  @IsInt() @Min(0) revision!: number;
  @IsString() @Matches(/^[a-f0-9]{64}$/) fingerprint!: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) digest!: string;
  @Equals('UPGRADE ROADMAP') confirmation!: 'UPGRADE ROADMAP';
}
