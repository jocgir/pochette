// Pochette's emails: the frame they share (the codes of auth.ts), and the one that tells someone they are asked to free an
// idea they took. That one goes to a mailbox that may be shared, and may show on a locked screen: it names neither the
// idea, nor its list, nor anyone.
import { accountsConfig, langOf, sendAccountMail, throttle, underLimit, type AccountsConfig, type Lang, type Mail } from 'descaps-common';
import { formatDate, isLang } from 'descaps-common/i18n';
import { t, type MessageKey } from './i18n.ts';
import type { Holder } from './reservations.ts';
import { ANSWER_DAYS } from './rules.ts';
import type { Env } from './types.ts';

/** The accounts' settings. The breached-password check is skipped only on a local run that asks for it (the tests). */
export const config = (env: Env): AccountsConfig =>
  accountsConfig(env.PL, env.ACCOUNTS_SECRET, env.DEV === '1', env.DEV === '1' && env.OFFLINE === '1' ? { breachCheck: false } : {});

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** An email's content (HTML) in Pochette's frame: its name in the person's language, its colours. */
export const framed = (app: string, html: string, host: string): string =>
  `<div style="background:#e6f4f3;padding:24px 12px;font-family:'Nunito Sans',system-ui,sans-serif;color:#0d2b2f">` +
  `<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #cfe5e4;border-radius:18px;overflow:hidden">` +
  `<div style="background:#0a6a70;color:#fff;padding:16px 22px;font:700 24px Fredoka,'Nunito Sans',sans-serif">${esc(app)}</div>` +
  `<div style="padding:8px 22px 18px;font-size:16px;line-height:1.5">${html}</div></div>` +
  `<p style="text-align:center;color:#4b686b;font-size:13px;margin:14px 0 0">${esc(host)}</p></div>`;

/** Every email of descaps.ca, the sign-in codes first, shares 90 a day (descaps-common's `day:app` counter). So these stop
 *  well before: so many a day for one person asking, for all of Pochette, and none once that counter reaches `shared`.
 *  Past a limit nothing is said: the request still shows in the app. */
export const ASK_MAILS = { perAsker: 10, perDay: 20, shared: 60 };
const DAY = 864e5;

/** What the holder reads. `next`: when the idea may be freed without them. */
export function askMail(lang: Lang, next: string, site: string): Mail {
  const say = (k: MessageKey): string =>
    t(lang, k, { next: formatDate(lang, next, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Toronto' }) });
  const lines = [say('mail.ask.intro'), say('mail.ask.answer')],
    why = say('mail.ask.discreet'),
    app = say('mail.appName');
  return {
    subject: say('mail.ask.subject'),
    text: `${lines.join('\n\n')}\n\n${say('mail.ask.open')}\n${site}\n\n${why}`,
    html: framed(
      app,
      lines.map(l => `<p>${esc(l)}</p>`).join('') +
        `<p style="margin:20px 0"><a href="${esc(site)}" style="display:inline-block;background:#0a6a70;color:#fff;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:24px">${esc(say('mail.ask.open'))}</a></p>` +
        `<p style="color:#4b686b;font-size:13px">${esc(why)}</p>`,
      new URL(site).host,
    ),
  };
}
/** Pochette's address: never the request's own, which its sender chooses, but on a local run. */
const siteOf = (env: Env, req: Request): string =>
  new URL(env.POCHETTE_URL || (env.DEV === '1' ? new URL(req.url).origin : 'https://pochette.descaps.ca')).href;

/** Emails whoever holds an idea that `asker` just asked for: an account with a confirmed address, in its language (else the
 *  request's). To run after the answer: who asks must not learn whether an email went out, nor why not. */
export async function mailHolder(env: Env, req: Request, holder: Holder, asker: string, lang: Lang): Promise<void> {
  if (holder.kind !== 'account' || !env.PL) return;
  try {
    const next = new Date(Date.now() + ANSWER_DAYS * DAY).toISOString(),
      to = await env.PL.prepare(
        'SELECT a.email, a.lang FROM accounts a JOIN account_emails e ON e.email=a.email AND e.account_id=a.id WHERE a.id=?',
      )
        .bind(holder.id)
        .first<{ email: string; lang: string | null }>();
    if (!to) return;
    const cfg = config(env),
      theirs = isLang(to.lang) ? to.lang : lang;
    await underLimit(cfg.db, 'day:app', ASK_MAILS.shared, DAY, 'account.tooManyMailsToday');
    await throttle(cfg.db, 'pochette:ask:' + asker, ASK_MAILS.perAsker, DAY, 'account.tooManyMailsToday');
    await throttle(cfg.db, 'pochette:ask', ASK_MAILS.perDay, DAY, 'account.tooManyMailsToday');
    await sendAccountMail(cfg, to.email, askMail(langOf(theirs), next, siteOf(env, req)), t(langOf(theirs), 'mail.appName'));
  } catch (e) {
    // Neither the address nor the idea: only what kind of failure.
    console.log('Request email not sent:', (e as { key?: string }).key ?? (e as Error).name);
  }
}
