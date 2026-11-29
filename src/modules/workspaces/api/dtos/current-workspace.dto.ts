import type { WorkspaceRole, WorkspaceType } from '../../persistence/enums/workspace.enums';
export interface CurrentWorkspaceDto {
  readonly id: string;
  readonly name: string;
  readonly type: WorkspaceType;
  readonly role: WorkspaceRole;
}
