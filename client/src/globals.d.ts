/// <reference types="vite/client" />

interface PlivoEvents {
  onLogin: [];
  onLoginFailed: [error: unknown];
  onIncomingCall: [callerName: string, extraHeaders: unknown, callInfo?: { callUUID?: string }];
  onIncomingCallCanceled: [];
  onCallAnswered: [];
  onCallTerminated: [];
  onCallFailed: [reason: unknown];
  onCalling: [];
  onMediaConnected: [];
}

interface PlivoBrowserClient {
  on<K extends keyof PlivoEvents>(event: K, handler: (...args: PlivoEvents[K]) => void): void;
  login(username: string, password: string): void;
  logout(): void;
  answer(uuid?: string): void;
  reject(uuid?: string): void;
  hangup(): void;
  sendDtmf(digits: string): void;
  mute(): void;
  unmute(): void;
  call(destination: string): void;
}

interface PlivoBrowser {
  client: PlivoBrowserClient;
}

interface Window {
  Plivo?: new (options: {
    debug: string;
    permOnClick: boolean;
    enableTracking: boolean;
    closeProtection: boolean;
  }) => PlivoBrowser;
  webkitAudioContext?: typeof AudioContext;
}
