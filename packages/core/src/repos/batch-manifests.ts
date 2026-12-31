import * as Batches from "@stargrep/ai/batches";
import * as Summarize from "@stargrep/ai/summarize";
import * as Db from "@stargrep/db";
import { Login, ObjectId, type RepoFacts, RepoId, RepoName } from "@stargrep/github/schemas";
import { BatchId, InputHash } from "@stargrep/knowledge/ids";
import * as Arr from "effect/Array";
import * as SecureRandom from "effect/crypto/SecureRandom";
import type * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as BlobStore from "./blob-store.ts";

// The manifest of a provider batch and its stored request, which the prefill and the Worker's enrichment both write.

// The lease a batch's repos hold, longer than the Gateway's 24-hour batch window, so no sweep or consumer finds one of
// its repos due while the batch is open. A driver waiting on a batch renews it every leaseRenewal, and resume moves it
// forward too.
export const batchLease = Duration.hours(26);

// What the request object holds: the exact request, and for each item what capture and embedding need. Resume reads
// it back instead of rebuilding prompts from facts that may have moved since.
export const StoredItem = Schema.Struct({
  repoId: RepoId,
  inputHash: InputHash,
  readmeOid: Schema.NullOr(ObjectId),
  owner: Login,
  name: RepoName,
  description: Schema.NullOr(Schema.String),
  input: Schema.Struct({
    fullName: Schema.String,
    description: Schema.String,
    topics: Schema.Array(Schema.String),
    readme: Schema.String,
  }),
});
export type StoredItem = typeof StoredItem.Type;

export const StoredRequest = Schema.Struct({ request: Batches.BatchRequest, items: Schema.Array(StoredItem) });
export type StoredRequest = typeof StoredRequest.Type;

const StoredJson = Schema.fromJsonString(StoredRequest);
const encodeStored = Schema.encodeEffect(StoredJson);
export const decodeStored = Schema.decodeUnknownOption(StoredJson);

export interface Written {
  readonly manifest: Db.Manifest;
  readonly stored: StoredRequest;
}

// One item of a request: the prompt sent, and what capture and embedding need about it.
export interface Item {
  readonly stored: StoredItem;
  readonly text: string;
}

export const itemOf = (facts: RepoFacts, inputHash: InputHash, readme: string | null): Item => {
  const { text, input } = Summarize.promptOf({
    fullName: `${facts.owner}/${facts.name}`,
    description: facts.description,
    topics: facts.topics,
    language: facts.language,
    readme,
  });
  const { id: repoId, owner, name, description } = facts;
  return { text, stored: { repoId, inputHash, readmeOid: facts.readme?.oid ?? null, owner, name, description, input } };
};

// The items of a stored request whose repos are open, each with its place in the request.
export const itemsOf = (stored: StoredRequest, open: ReadonlySet<number>) =>
  Arr.zip(stored.items, stored.request.prompts).flatMap(([item, text], index) =>
    open.has(item.repoId) ? [{ item: { stored: item, text } satisfies Item, index }] : [],
  );

export const newId = SecureRandom.SecureRandom.use((random) => random.uuidV4()).pipe(
  Effect.provide(SecureRandom.layerWebCrypto),
);

// A manifest under gathered/ holds summaries enrichment left for the Worker's next batch. It is never sent as it stands:
// that run moves its items to a manifest under requests/. So a manifest under requests/ may have been sent, even when a
// crash lost the batch's ID, and only its own request may be sent again.
export const objectKeys = {
  requests: (requestKey: string) => `prefill/requests/${requestKey}.json`,
  gathered: (requestKey: string) => `prefill/gathered/${requestKey}.json`,
} as const;

export const isGathered = (manifest: Db.Manifest) =>
  manifest.requestObject === objectKeys.gathered(manifest.requestKey);

// Writes a request's manifest, then stores the request before the caller's transaction commits, so every committed
// manifest can be resumed. The caller gives the repos this lease in the same transaction, so a crash leaves both or
// neither. None means an open manifest already holds the request's key.
export const write = Effect.fn("BatchManifests.write")(function* (input: {
  readonly under: keyof typeof objectKeys;
  readonly adapter: Db.BatchAdapter;
  readonly recipe: number;
  readonly request: Batches.BatchRequest;
  readonly items: ReadonlyArray<Item>;
  readonly leaseUntil: DateTime.Utc;
  readonly retryOf: BatchId | null;
}) {
  const db = yield* Db.Db;
  const blobs = yield* BlobStore.BlobStore;
  const stored: StoredRequest = { request: input.request, items: input.items.map((item) => item.stored) };
  const requestKey = yield* Batches.requestKey(input.request);
  const draft: Db.NewManifest = {
    id: BatchId.make(yield* newId),
    adapter: input.adapter,
    model: input.request.model,
    recipe: input.recipe,
    requestKey,
    requestObject: objectKeys[input.under](requestKey),
    repoIds: stored.items.map((item) => item.repoId),
    inputHashes: stored.items.map((item) => item.inputHash),
    leaseUntil: input.leaseUntil,
    retryOf: input.retryOf,
  };
  const id = yield* db.knowledge.prepareBatch(draft);
  if (Option.isNone(id)) return Option.none<Written>();
  yield* blobs.put(draft.requestObject, yield* Effect.orDie(encodeStored(stored)));
  return Option.some<Written>({
    manifest: { ...draft, id: id.value, providerBatchId: null, state: "prepared" },
    stored,
  });
});
