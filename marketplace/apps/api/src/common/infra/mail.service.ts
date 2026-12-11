import { Global, Injectable, Logger, Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { env } from '../../config/env';
import { JobsService } from './jobs.service';

export interface MailMessage { to: string; subject: string; html: string; text?: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

@Injectable()
export class MailService {
  private readonly log = new Logger('Mail');
  private readonly transport = env.smtp.host
    ? nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465, requireTLS: env.smtp.requireTls,
        auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined })
    : null;

  constructor(private readonly jobs: JobsService) {
    this.jobs.register('mail.send', (m: MailMessage) => this.deliver(m));
  }

  /** Queue an email (retried by the job system on transient SMTP failures). */
  send(msg: MailMessage): Promise<void> {
    return this.jobs.enqueue('mail.send', msg);
  }

  private async deliver(m: MailMessage): Promise<void> {
    if (!this.transport) {
      this.log.log(`[mail disabled] to=${m.to} subject="${m.subject}"`);
      // Development only: surface links and one-time codes so email flows can be used without SMTP.
      if (env.nodeEnv !== 'production') {
        const links = [...String(m.html ?? '').matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
        const codes = [...String(m.html ?? '').matchAll(/<b>(\d{4,8})<\/b>/g)].map((x) => x[1]);
        if (links.length || codes.length) this.log.log(`[mail disabled] ${[...links, ...codes.map((c) => `code ${c}`)].join(' | ')}`);
      }
      return;
    }
    await this.transport.sendMail({ from: env.smtp.from, to: m.to, subject: m.subject, html: m.html, text: m.text });
  }

  /** Minimal branded layout; store branding is injected by callers. */
  layout(title: string, bodyHtml: string, brand = 'MrsMuraari Collections'): string {
    return `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#F4F1FA;padding:24px">
<table width="100%" style="max-width:600px;margin:auto;background:#fff;border-radius:8px;padding:24px">
<tr><td><h2 style="color:#240E4E;border-bottom:3px solid #FFE956;padding-bottom:8px;margin-top:0">${esc(brand)}</h2><h3>${esc(title)}</h3>${bodyHtml}
<p style="color:#888;font-size:12px;margin-top:32px">This is an automated message from ${esc(brand)}.</p></td></tr></table></body></html>`;
  }

  escape = esc;
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
