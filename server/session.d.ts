import type { Role } from '../shared/contracts.ts';
import 'express-session';

declare module 'express-session' {
  interface SessionData {
    agent: boolean;
    user: string;
    userId: string;
    role: Role;
    passwordChangedAt: string;
  }
}
