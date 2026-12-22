import { createTransport, Transporter } from 'nodemailer';
import type { Env } from '../config/env';

export interface OutboundMessage {
  to: string;
  subject?: string;
  body: string;
}

export interface MessageDriver {
  readonly name: string;
  send(message: OutboundMessage): Promise<void>;
}

/** Development and test only: the message stays in the delivery log and goes nowhere. */
export class LogDriver implements MessageDriver {
  readonly name = 'log';
  async send(): Promise<void> {}
}

export class SmtpDriver implements MessageDriver {
  readonly name = 'smtp';
  private readonly transport: Transporter;

  constructor(private readonly env: Env) {
    this.transport = createTransport(env.SMTP_URL!);
  }

  async send(message: OutboundMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.env.EMAIL_FROM,
      to: message.to,
      subject: message.subject ?? 'Notification',
      text: message.body,
    });
  }
}

/**
 * Generic HTTP SMS gateway: POST JSON {to, text, from} with a bearer token.
 * Nepali aggregators differ slightly in field names; adapt here once a provider is chosen.
 */
export class HttpSmsDriver implements MessageDriver {
  readonly name = 'http';

  constructor(private readonly env: Env) {}

  async send(message: OutboundMessage): Promise<void> {
    const res = await fetch(this.env.SMS_HTTP_URL!, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.env.SMS_HTTP_TOKEN}` },
      body: JSON.stringify({ to: message.to, text: message.body, from: this.env.SMS_SENDER }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`SMS gateway responded ${res.status}`);
  }
}
