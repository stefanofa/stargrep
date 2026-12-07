import { expect } from "bun:test";
import * as it from "@stargrep/testing";
import * as Effect from "effect/Effect";
import { UserId } from "../src/auth-schema.ts";
import * as Db from "../src/db.ts";
import * as TestDatabase from "./database.ts";
import { model } from "./fixtures.ts";

const signUp = (name: string, email = `${name}@example.test`, verified = true) =>
  Effect.gen(function* () {
    yield* (yield* TestDatabase.TestDatabase).query(
      `insert into "user" (id, name, email, email_verified) values ($1, $2, $3, $4)`,
      [name, name, email, verified],
    );
    return UserId.make(name);
  });

const waitlist = Effect.flatMap(Effect.service(TestDatabase.TestDatabase), (database) =>
  database.query("select user_id from monthly_picks order by user_id"),
);

const cases = (test: { readonly effect: it.Tester<Db.Db | TestDatabase.TestDatabase> }) => {
  test.effect("a user is off until they opt in, and a repeated switch changes nothing", () =>
    Effect.gen(function* () {
      const { monthlyPicks } = yield* Db.Db;
      const ada = yield* signUp("ada");
      expect(yield* monthlyPicks.read(ada)).toEqual({ optedIn: false, to: "ada@example.test" });

      expect([yield* monthlyPicks.set(ada, true), yield* monthlyPicks.set(ada, true)]).toEqual([true, false]);
      expect(yield* monthlyPicks.read(ada)).toEqual({ optedIn: true, to: "ada@example.test" });
      expect(yield* waitlist).toEqual([{ user_id: "ada" }]);

      expect([yield* monthlyPicks.set(ada, false), yield* monthlyPicks.set(ada, false)]).toEqual([true, false]);
      expect(yield* monthlyPicks.read(ada)).toEqual({ optedIn: false, to: "ada@example.test" });
      expect(yield* waitlist).toEqual([]);
    }),
  );

  test.effect("names no address when GitHub gave a noreply or unverified one, since mail there reaches nobody", () =>
    Effect.gen(function* () {
      const { monthlyPicks } = yield* Db.Db;
      const hidden = yield* signUp("hidden", "583231+hidden@users.noreply.github.com");
      const unverified = yield* signUp("unverified", "unverified@example.test", false);
      expect([yield* monthlyPicks.read(hidden), yield* monthlyPicks.read(unverified)]).toEqual([
        { optedIn: false, to: null },
        { optedIn: false, to: null },
      ]);
    }),
  );

  test.effect("deleting a user takes them off the waitlist", () =>
    Effect.gen(function* () {
      const { monthlyPicks } = yield* Db.Db;
      const grace = yield* signUp("grace");
      yield* monthlyPicks.set(grace, true);
      yield* (yield* TestDatabase.TestDatabase).query(`delete from "user" where id = $1`, [grace]);
      expect(yield* waitlist).toEqual([]);
    }),
  );
};

it.layer(TestDatabase.layerMemory({ embeddingModel: model }), { timeout: 30_000 })("PGlite monthly picks", cases);
it.layer(TestDatabase.layerNodePostgres({ embeddingModel: model }), { timeout: 30_000 })(
  "node-postgres monthly picks",
  cases,
);
