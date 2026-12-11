import nodemailer from 'nodemailer';

const env = process.env;
const host = env.SMTP_HOST;
const port = Number(env.SMTP_PORT || 587);
export const mailFrom = env.SMTP_FROM || '';
export const organization = (env.ORGANIZATION_NAME || 'RAINY QR Secure').replace(/[\r\n]/g, ' ').slice(0, 120);

export function validMailbox(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(value) &&
    !value.includes('..') && value.split('@')[0].length <= 64;
}

if (host && (!validMailbox(mailFrom) || (!Number.isInteger(port) || port < 1 || port > 65535) || Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD))) {
  throw new Error('Check SMTP_FROM, SMTP_PORT and SMTP credentials.');
}

export const mailer = host ? nodemailer.createTransport({
  host,
  port,
  secure: port === 465,
  requireTLS: port !== 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 12000,
  disableFileAccess: true,
  disableUrlAccess: true
}) : null;
