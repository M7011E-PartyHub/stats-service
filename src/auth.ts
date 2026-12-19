import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export interface AuthUser {
  sub: string;
  username?: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface AuthOptions {
  issuer: string;
  getKey: JWTVerifyGetKey;
}

/**
 * Creates Express middleware that validates Keycloak RS256 Bearer JWTs.
 * Pass `createRemoteJWKSet(new URL(jwksUri))` in production and `createLocalJWKSet(...)` in tests.
 */
export function createAuthMiddleware(options: AuthOptions): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      res.status(401).json({ error: "Missing or invalid Authorization header" });
      return;
    }

    const token = header.slice("Bearer ".length).trim();
    try {
      const { payload } = await jwtVerify(token, options.getKey, {
        issuer: options.issuer,
        algorithms: ["RS256"],
        clockTolerance: 5,
      });

      if (typeof payload.sub !== "string" || payload.sub.length === 0) {
        res.status(401).json({ error: "Token missing subject (sub)" });
        return;
      }

      const realmAccess = payload.realm_access as { roles?: unknown } | undefined;
      const roles = Array.isArray(realmAccess?.roles)
        ? realmAccess.roles.filter((r): r is string => typeof r === "string")
        : [];

      req.user = {
        sub: payload.sub,
        username: typeof payload.preferred_username === "string" ? payload.preferred_username : undefined,
        roles,
      };
      next();
    } catch (err) {
      console.warn('[auth] JWT verification failed:', err instanceof Error ? err.message : err);
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

export function createKeycloakAuth(issuer: string, jwksUri: string): RequestHandler {
  return createAuthMiddleware({
    issuer,
    getKey: createRemoteJWKSet(new URL(jwksUri)),
  });
}