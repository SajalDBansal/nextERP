export type AuthenticatedUser = {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  status: string;
  emailVerified: Date | string | null;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
      authToken?: string;
    }
  }
}
