import { outcomeOf as callOutcome, recordingStateOf as callRecordingState } from '../../../shared/call-state.ts';

const OUTCOME_TONES = {
  Ringing: 'warn',
  'In progress': 'info',
  Rejected: 'warn',
  Answered: 'ok',
  'Attempted: busy': 'warn',
  'Attempted: no answer': 'warn',
  'Attempted: cancelled': 'warn',
};

/** The outcome word, plus the colour the table uses for it. */
export function outcomeOf(call) {
  const label = callOutcome(call);
  return { label, tone: OUTCOME_TONES[label] || 'bad' };
}

const RECORDING_TONES = { Saved: 'ok', 'No audio': 'grey', 'In call': 'grey' };

/** The recording word, plus the colour the table uses for it. */
export function recordingStateOf(call, now = Date.now()) {
  const label = callRecordingState(call, now);
  return { label, tone: RECORDING_TONES[label] || 'warn' };
}
