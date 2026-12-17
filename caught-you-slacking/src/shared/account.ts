/** Only these values cross the renderer boundary. Sessions and tokens stay in main. */
export type AccountRequest =
  | { action: 'status' | 'signOut' | 'openLocal' }
  | { action: 'signIn' | 'signUp'; email: string; password: string };

export interface AccountStatus {
  mode: 'locked' | 'local' | 'verified' | 'switching';
  configured: boolean;
  hasLocal: boolean;
  email?: string;
  notice?: string;
  error?: string;
}
