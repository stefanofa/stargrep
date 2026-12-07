import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { type UserId, user } from "../auth-schema.ts";
import type { DbQueryFailed } from "../errors.ts";
import * as Postgres from "../postgres.ts";
import { monthlyPicks } from "../schema.ts";

export interface Picks {
  readonly optedIn: boolean;
  // The email address GitHub gave at sign-in, when mail to it can reach someone: verified, and not GitHub's noreply
  // address.
  readonly to: string | null;
}

export interface Queries {
  readonly read: (userId: UserId) => Effect.Effect<Picks, DbQueryFailed>;
  // Whether the row changed, so a repeated opt-in or opt-out counts once.
  readonly set: (userId: UserId, optedIn: boolean) => Effect.Effect<boolean, DbQueryFailed>;
}

const reachable = (email: string, verified: boolean) =>
  verified && !email.toLowerCase().endsWith("@users.noreply.github.com") ? email : null;

export const make = Effect.gen(function* () {
  const { run } = yield* Postgres.Postgres;
  return {
    read: (userId) =>
      run("monthlyPicks.read", (db) =>
        db
          .select({ email: user.email, verified: user.emailVerified, optedIn: monthlyPicks.userId })
          .from(user)
          .leftJoin(monthlyPicks, eq(monthlyPicks.userId, user.id))
          .where(eq(user.id, userId)),
      ).pipe(
        Effect.map(([row]) => ({
          optedIn: row?.optedIn != null,
          to: row === undefined ? null : reachable(row.email, row.verified),
        })),
      ),
    set: (userId, optedIn) =>
      run("monthlyPicks.set", (db) =>
        optedIn
          ? db.insert(monthlyPicks).values({ userId }).onConflictDoNothing().returning({ userId: monthlyPicks.userId })
          : db.delete(monthlyPicks).where(eq(monthlyPicks.userId, userId)).returning({ userId: monthlyPicks.userId }),
      ).pipe(Effect.map((rows) => rows.length > 0)),
  } satisfies Queries;
});
