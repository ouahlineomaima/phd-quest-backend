export interface ResearchInitializationState {
  templateVersion: 1;
  source: 'explicit' | 'restore' | 'empty';
  initializedAt: Date;
}
