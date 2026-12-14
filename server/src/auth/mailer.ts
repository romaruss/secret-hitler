import { env } from '../env.js';
import { logger } from '../logger.js';

interface Mailer {
  sendPasscode(email: string, name: string, passcode: string): Promise<void>;
}

class ConsoleMailer implements Mailer {
  async sendPasscode(email: string, name: string, passcode: string): Promise<void> {
    logger.info(`[mailer] passcode for ${name} <${email}>: ${passcode}`);
  }
}

const createSmtpMailer = async (): Promise<Mailer> => {
  if (!env.SMTP_HOST) {
    return new ConsoleMailer();
  }

  const { default: nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER && env.SMTP_PASS ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });

  return {
    async sendPasscode(email: string, name: string, passcode: string): Promise<void> {
      await transport.sendMail({
        from: env.SMTP_FROM,
        to: email,
        subject: `Your Secret Hitler Online passcode: ${passcode}`,
        text: `Hi ${name},\n\nYour passcode is ${passcode}. It expires in 10 minutes.\n`,
        html: `<p>Hi ${name},</p><p>Your passcode is <strong>${passcode}</strong>. It expires in 10 minutes.</p>`,
      });
    },
  };
};

let mailerPromise: Promise<Mailer> | undefined;

export const getMailer = (): Promise<Mailer> => {
  mailerPromise ??= createSmtpMailer();
  return mailerPromise;
};
