import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import pg from "pg";
import * as Db from "../src/db.ts";
import { EmbeddingModelId } from "../src/embedding.ts";

// Runs the nightly alternatives refresh until no list is due, so a stage gets every repo page's alternatives without
// waiting a week of nights. The Db layer checks the embedding model it is built with against the database's, so this
// reads the database's own model first and never stores another.
const storedModel = async (url: string) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ model: string }>("select model from embedding_settings");
    return Schema.decodeUnknownSync(EmbeddingModelId)(rows[0]?.model);
  } finally {
    await client.end();
  }
};

const program = Effect.gen(function* () {
  const url = process.env.DATABASE_URL;
  if (url === undefined) return yield* Effect.die(new Error("Set DATABASE_URL to the database to refresh"));
  const model = yield* Effect.promise(() => storedModel(url));
  yield* Effect.gen(function* () {
    const db = yield* Db.Db;
    for (;;) {
      const refreshed = yield* db.alternatives.refresh(yield* DateTime.now);
      yield* Console.log("Alternatives refreshed", refreshed);
      if (refreshed.ranked === 0) return;
    }
  }).pipe(Effect.provide(Db.layerNodePostgres({ connectionString: Redacted.make(url), embeddingModel: model })));
});

Effect.runPromise(program);
