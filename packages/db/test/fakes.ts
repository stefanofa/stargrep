import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Db from "../src/db.ts";

export { accountRow, repo } from "./fixtures.ts";
export { summarize } from "./summaries.ts";

type Overrides = { readonly [Group in keyof Db.Db["Service"]]?: Partial<Db.Db["Service"][Group]> };

const unexpected = (query: string) => () => Effect.die(new Error(`Unexpected Db query: ${query}`));

const defaults = {
  accounts: {
    upsert: unexpected("accounts.upsert"),
    upsertLooked: unexpected("accounts.upsertLooked"),
    claim: unexpected("accounts.claim"),
    claimedBy: unexpected("accounts.claimedBy"),
    get: unexpected("accounts.get"),
    byLogin: unexpected("accounts.byLogin"),
    require: unexpected("accounts.require"),
    setOwnedRepoStars: unexpected("accounts.setOwnedRepoStars"),
    setStarredCount: unexpected("accounts.setStarredCount"),
    recordStarSync: unexpected("accounts.recordStarSync"),
    dueForStarCheck: unexpected("accounts.dueForStarCheck"),
    recordStarChecks: unexpected("accounts.recordStarChecks"),
  },
  repos: {
    upsertRefs: unexpected("repos.upsertRefs"),
    saveListed: unexpected("repos.saveListed"),
    markUserStarred: unexpected("repos.markUserStarred"),
    pendingEnrichment: unexpected("repos.pendingEnrichment"),
    saveFacts: unexpected("repos.saveFacts"),
    saveCounts: unexpected("repos.saveCounts"),
    saveFactsAndLease: unexpected("repos.saveFactsAndLease"),
    summarized: unexpected("repos.summarized"),
    saveEmbedding: unexpected("repos.saveEmbedding"),
    metadataDue: unexpected("repos.metadataDue"),
    saveMetadataEmbeddings: unexpected("repos.saveMetadataEmbeddings"),
    metadataSweepable: unexpected("repos.metadataSweepable"),
    saveIcon: unexpected("repos.saveIcon"),
    markIconChecked: unexpected("repos.markIconChecked"),
    saveOwners: unexpected("repos.saveOwners"),
    dueIcons: unexpected("repos.dueIcons"),
    get: unexpected("repos.get"),
    require: unexpected("repos.require"),
    getMany: unexpected("repos.getMany"),
    recordEnrichFailures: unexpected("repos.recordEnrichFailures"),
    sweepable: unexpected("repos.sweepable"),
    dueDirectly: unexpected("repos.dueDirectly"),
    inSummaryOrder: unexpected("repos.inSummaryOrder"),
    lease: unexpected("repos.lease"),
    settleFailures: unexpected("repos.settleFailures"),
    defer: unexpected("repos.defer"),
    summaryBacklog: unexpected("repos.summaryBacklog")(),
    pendingSummaries: unexpected("repos.pendingSummaries"),
    summaryCandidates: unexpected("repos.summaryCandidates"),
  },
  stars: {
    upsert: unexpected("stars.upsert"),
    applySnapshot: unexpected("stars.applySnapshot"),
    list: unexpected("stars.list"),
    library: unexpected("stars.library"),
    page: unexpected("stars.page"),
    pageStarts: unexpected("stars.pageStarts"),
    enrichment: unexpected("stars.enrichment"),
    languages: unexpected("stars.languages"),
    days: unexpected("stars.days"),
    topics: unexpected("stars.topics"),
    churn: unexpected("stars.churn"),
    newToYou: unexpected("stars.newToYou"),
  },
  search: {
    hybrid: unexpected("search.hybrid"),
    matchesAsPrefix: unexpected("search.matchesAsPrefix"),
    nearNames: unexpected("search.nearNames"),
  },
  similar: {
    near: unexpected("similar.near"),
  },
  syncRequests: {
    get: unexpected("syncRequests.get"),
    claim: unexpected("syncRequests.claim"),
    ahead: unexpected("syncRequests.ahead"),
    schedule: unexpected("syncRequests.schedule"),
    settle: unexpected("syncRequests.settle"),
    prune: unexpected("syncRequests.prune"),
  },
  rateLines: {
    wait: unexpected("rateLines.wait"),
    reserve: unexpected("rateLines.reserve"),
    release: unexpected("rateLines.release"),
    prune: unexpected("rateLines.prune"),
  },
  usage: {
    increment: unexpected("usage.increment"),
    get: unexpected("usage.get"),
  },
  knowledge: {
    capture: unexpected("knowledge.capture"),
    prepareBatch: unexpected("knowledge.prepareBatch"),
    submittedBatch: unexpected("knowledge.submittedBatch"),
    openBatches: unexpected("knowledge.openBatches")(),
    extendBatch: unexpected("knowledge.extendBatch"),
    closeBatch: unexpected("knowledge.closeBatch"),
    dropBatch: unexpected("knowledge.dropBatch"),
    moveLease: unexpected("knowledge.moveLease"),
    lockRepos: unexpected("knowledge.lockRepos"),
    claimPrefill: unexpected("knowledge.claimPrefill"),
    heartbeatPrefill: unexpected("knowledge.heartbeatPrefill"),
    releasePrefill: unexpected("knowledge.releasePrefill"),
    recordFailed: unexpected("knowledge.recordFailed"),
    mint: unexpected("knowledge.mint"),
    labels: unexpected("knowledge.labels"),
    project: unexpected("knowledge.project"),
    stale: unexpected("knowledge.stale"),
    refillKeys: unexpected("knowledge.refillKeys"),
    count: unexpected("knowledge.count")(),
    countAtoms: unexpected("knowledge.countAtoms")(),
    allocate: unexpected("knowledge.allocate"),
    revision: unexpected("knowledge.revision")(),
    decisions: unexpected("knowledge.decisions")(),
    rules: unexpected("knowledge.rules")(),
    decide: unexpected("knowledge.decide"),
    subjects: unexpected("knowledge.subjects"),
    minted: unexpected("knowledge.minted"),
    reach: unexpected("knowledge.reach"),
    examples: unexpected("knowledge.examples"),
    floor: unexpected("knowledge.floor"),
    variants: unexpected("knowledge.variants")(),
  },
  // Every procedure that answers repos reads their atoms, so a fake repo holds none unless a test says otherwise.
  facets: {
    held: () => Effect.succeed(new Map()),
    matching: () => Effect.succeed({ atoms: new Map(), labels: {} }),
    lookup: unexpected("facets.lookup"),
  },
  monthlyPicks: {
    read: unexpected("monthlyPicks.read"),
    set: unexpected("monthlyPicks.set"),
  },
  starImports: {
    claim: unexpected("starImports.claim"),
    heartbeat: unexpected("starImports.heartbeat"),
    release: unexpected("starImports.release"),
  },
  iconBackfill: {
    start: unexpected("iconBackfill.start")(),
    advance: unexpected("iconBackfill.advance"),
  },
  people: {
    refresh: unexpected("people.refresh"),
    page: unexpected("people.page"),
    like: unexpected("people.like"),
    starredBy: unexpected("people.starredBy"),
  },
  follows: {
    follow: unexpected("follows.follow"),
    unfollow: unexpected("follows.unfollow"),
    list: unexpected("follows.list"),
    followed: unexpected("follows.followed"),
    stars: unexpected("follows.stars"),
    repos: unexpected("follows.repos"),
    starredBy: unexpected("follows.starredBy"),
    known: unexpected("follows.known"),
  },
  topics: {
    refresh: unexpected("topics.refresh"),
    page: unexpected("topics.page"),
    resolve: unexpected("topics.resolve"),
    pages: unexpected("topics.pages"),
    size: unexpected("topics.size"),
    list: unexpected("topics.list"),
  },
  trending: {
    refresh: unexpected("trending.refresh"),
    page: unexpected("trending.page"),
  },
  alternatives: {
    refresh: unexpected("alternatives.refresh"),
  },
  repoPages: {
    resolve: unexpected("repoPages.resolve"),
    remember: unexpected("repoPages.remember"),
    page: unexpected("repoPages.page"),
    list: unexpected("repoPages.list"),
  },
} satisfies Db.Db["Service"];

export const makeDb = (overrides: Overrides = {}): Db.Db["Service"] =>
  Db.Db.of({
    accounts: { ...defaults.accounts, ...overrides.accounts },
    repos: { ...defaults.repos, ...overrides.repos },
    stars: { ...defaults.stars, ...overrides.stars },
    search: { ...defaults.search, ...overrides.search },
    similar: { ...defaults.similar, ...overrides.similar },
    syncRequests: { ...defaults.syncRequests, ...overrides.syncRequests },
    rateLines: { ...defaults.rateLines, ...overrides.rateLines },
    usage: { ...defaults.usage, ...overrides.usage },
    knowledge: { ...defaults.knowledge, ...overrides.knowledge },
    facets: { ...defaults.facets, ...overrides.facets },
    monthlyPicks: { ...defaults.monthlyPicks, ...overrides.monthlyPicks },
    starImports: { ...defaults.starImports, ...overrides.starImports },
    iconBackfill: { ...defaults.iconBackfill, ...overrides.iconBackfill },
    people: { ...defaults.people, ...overrides.people },
    follows: { ...defaults.follows, ...overrides.follows },
    topics: { ...defaults.topics, ...overrides.topics },
    trending: { ...defaults.trending, ...overrides.trending },
    alternatives: { ...defaults.alternatives, ...overrides.alternatives },
    repoPages: { ...defaults.repoPages, ...overrides.repoPages },
  });

// The reservation rule of the rate_lines upsert, kept in a map, for a fake database behind procedures that meter.
export const memoryRateLines = (): Pick<Db.Db["Service"]["rateLines"], "reserve"> => {
  const busyUntil = new Map<Db.LineKey, number>();
  return {
    reserve: ({ line, at, cost, tolerance, maxWait, force }) =>
      Effect.sync(() => {
        const now = DateTime.toEpochMillis(at);
        const from = Math.max(busyUntil.get(line) ?? now, now);
        const startsAt = Math.max(now, from - Duration.toMillis(tolerance));
        if (!force && startsAt > now + Duration.toMillis(maxWait)) return Option.none();
        const endsAt = from + Duration.toMillis(cost);
        busyUntil.set(line, endsAt);
        return Option.some({
          line,
          cost,
          startsAt: DateTime.makeUnsafe(startsAt),
          endsAt: DateTime.makeUnsafe(endsAt),
          generation: 1,
          released: 0,
        });
      }),
  };
};
