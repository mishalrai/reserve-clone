import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { ENV, Env } from '../config/env';

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

/** Verifies a Google ID token's signature, issuer, audience and expiry. Replaced by a stub in tests. */
@Injectable()
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  constructor(@Inject(ENV) private readonly env: Env) {}

  async verify(idToken: string): Promise<GoogleIdentity> {
    if (!this.env.GOOGLE_CLIENT_ID) throw new ServiceUnavailableException('Google sign-in is not configured');
    const ticket = await this.client.verifyIdToken({ idToken, audience: this.env.GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email) throw new Error('Token has no identity');
    return { sub: p.sub, email: p.email, emailVerified: p.email_verified === true, name: p.name ?? p.email.split('@')[0] };
  }
}
