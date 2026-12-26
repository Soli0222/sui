import { or } from "@sui/db";
import { createHash, randomBytes } from "node:crypto";
import { setCookie } from "hono/cookie";
import type { Context } from "hono";
import type { AuthSession } from "@sui/db";
import { prisma } from "./db";
import { loadOidcConfig } from "./oidc";
import type { OidcConfig } from "./oidc";

export const SESSION_COOKIE_NAME = "sui_session";
export const SESSION_TOKEN_PREFIX = "sui_sess_";
export const API_TOKEN_PREFIX = "sui_tok_";

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const MAX_SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const API_TOKEN_LAST_USED_THROTTLE_MS = 60 * 1000;

export function isSecureCookie(c: Context) {
  const envValue = process.env.SUI_COOKIE_SECURE;
  if (envValue === "true" || envValue === "1") {
    return true;
  }
  if (envValue === "false" || envValue === "0") {
    return false;
  }
  return c.req.header("x-forwarded-proto") === "https";
}

export function setSessionCookie(c: Context, token: string, expiresAt?: Date) {
  const now = Date.now();
  const maxAgeSeconds = expiresAt
    ? Math.max(0, Math.min(SESSION_LIFETIME_SECONDS, Math.ceil((expiresAt.getTime() - now) / 1000)))
    : SESSION_LIFETIME_SECONDS;
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: isSecureCookie(c),
    maxAge: maxAgeSeconds,
  });
}

export interface AuthInfo {
  kind: "session" | "token" | "oauth" | "disabled" | "none";
  readOnly: boolean;
  subject?: string;
  issuer?: string;
  oauthClientId?: string;
  scopes?: readonly string[];
  expiresAt?: number;
  resource?: string;
  sessionId?: string;
  apiTokenId?: string;
  authMode?: "enabled" | "disabled";
}

declare module "hono" {
  interface ContextVariableMap {
    auth: AuthInfo;
    authMode: "enabled" | "disabled";
  }
}

export function generateToken(prefix: string) {
  return `${prefix}${randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function generateSessionToken() {
  return generateToken(SESSION_TOKEN_PREFIX);
}

export function generateApiToken() {
  return generateToken(API_TOKEN_PREFIX);
}

export interface CreateAuthSessionInput {
  issuer: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  userAgent?: string;
}

export async function createAuthSession({ issuer, subject, email, emailVerified, userAgent }: CreateAuthSessionInput) {
  const token = generateSessionToken();
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_LIFETIME_MS);
  const maxExpiresAt = new Date(now + MAX_SESSION_LIFETIME_MS);
  const verified = emailVerified === true && typeof email === "string";
  const session = await prisma.orm.public.AuthSession.create({
    tokenHash: hashToken(token),
    issuer,
    subject,
    email: verified ? email.toLowerCase() : null,
    emailVerified: verified,
    userAgent,
    expiresAt,
    maxExpiresAt,
  });
  return { token, session };
}

function isSessionAllowed(session: AuthSession, oidc: OidcConfig) {
  if (session.issuer !== oidc.issuer) {
    return false;
  }
  if (oidc.allowedSubjects.length > 0 && oidc.allowedSubjects.includes(session.subject)) {
    return true;
  }
  if (oidc.allowedEmails.length > 0 && session.emailVerified && typeof session.email === "string") {
    const normalizedAllowed = oidc.allowedEmails.map((entry) => entry.toLowerCase());
    if (normalizedAllowed.includes(session.email.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export async function verifyAuthSession(token: string): Promise<{ session: AuthSession; extended: boolean } | null> {
  const tokenHash = hashToken(token);
  const session = await prisma.orm.public.AuthSession.where({ tokenHash }).first();
  const now = new Date();
  if (!session || session.expiresAt <= now || session.maxExpiresAt <= now) {
    return null;
  }

  const oidc = loadOidcConfig();
  if (!oidc || !isSessionAllowed(session, oidc)) {
    return null;
  }

  const nextExpiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
  const cappedExpiresAt = nextExpiresAt > session.maxExpiresAt ? session.maxExpiresAt : nextExpiresAt;
  const shouldExtend = session.lastUsedAt.getTime() + API_TOKEN_LAST_USED_THROTTLE_MS <= now.getTime();

  if (shouldExtend) {
    const updated = await prisma.orm.public.AuthSession.where({ id: session.id }).updateFirst({
      lastUsedAt: now,
      expiresAt: cappedExpiresAt,
    });
    if (!updated) return null;
    return { session: updated, extended: cappedExpiresAt.getTime() > session.expiresAt.getTime() };
  }

  return { session, extended: false };
}

export async function deleteAuthSession(token: string) {
  const session = await prisma.orm.public.AuthSession.where({ tokenHash: hashToken(token) }).first();
  if (session) {
    await prisma.orm.public.AuthSession.where({ id: session.id }).deleteFirst();
  }
  return session;
}

export async function deleteAuthSessionById(id: string, issuer: string, subject: string) {
  const count = await prisma.orm.public.AuthSession.where({ id, issuer, subject }).deleteAndCount();
  return count > 0;
}

export async function createApiTokenRecord(name: string, readOnly = false) {
  const token = generateApiToken();
  const record = await prisma.orm.public.ApiToken.create({
    name,
    tokenHash: hashToken(token),
    readOnly,
  });
  return { token, record };
}

export async function verifyApiToken(token: string) {
  const record = await prisma.orm.public.ApiToken.where({ tokenHash: hashToken(token) }).first();
  if (!record || record.revokedAt) {
    return null;
  }

  const now = new Date();
  if (!record.lastUsedAt || record.lastUsedAt.getTime() + API_TOKEN_LAST_USED_THROTTLE_MS <= now.getTime()) {
    await prisma.orm.public.ApiToken.where({ id: record.id }).updateFirst({ lastUsedAt: now });
  }

  return record;
}

export async function revokeApiToken(id: string) {
  const record = await prisma.orm.public.ApiToken.where({ id }).first();
  if (!record) {
    return null;
  }
  return prisma.orm.public.ApiToken.where({ id }).updateFirst({ revokedAt: new Date() });
}

export async function listApiTokens() {
  const records = await prisma.orm.public.ApiToken.where({ revokedAt: null })
    .orderBy(row => row.createdAt.desc())
    .select("id", "name", "readOnly", "lastUsedAt", "createdAt")
    .all();
  return records;
}

export async function cleanupExpiredSessions() {
  const now = new Date();
  await prisma.orm.public.AuthSession.where(row =>
    or(row.expiresAt.lte(now), row.maxExpiresAt.lte(now)),
  ).deleteAndCount();
}

export async function listAuthSessions(issuer: string, subject: string) {
  const now = new Date();
  return prisma.orm.public.AuthSession.where({ issuer, subject })
    .where(row => row.expiresAt.gt(now))
    .where(row => row.maxExpiresAt.gt(now))
    .orderBy(row => row.createdAt.desc())
    .select("id", "issuer", "subject", "userAgent", "expiresAt", "maxExpiresAt", "lastUsedAt", "createdAt")
    .all();
}

export async function getAuthSessionByIdForSubject(id: string, issuer: string, subject: string) {
  return prisma.orm.public.AuthSession.where({ id, issuer, subject }).first();
}

export async function revokeAuthSessions(issuer: string, subject: string) {
  return prisma.orm.public.AuthSession.where({ issuer, subject }).deleteAndCount();
}
