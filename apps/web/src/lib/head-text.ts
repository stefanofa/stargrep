// A page's title and description for search results.
export interface PageHead {
  readonly title: string;
  readonly description: string;
}

// The longest title and description that search results show whole, about 60 and 160 characters.
export const titleLimit = 60;
export const descriptionLimit = 160;

// The first option within the limit, or the last when none fits.
export const fits = (limit: number, options: ReadonlyArray<string>) =>
  options.find((option) => option.length <= limit) ?? options.at(-1) ?? "";

export const and = (words: ReadonlyArray<string>) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
