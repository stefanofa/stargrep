import { isGitHubLogin } from "@stargrep/github/login";
import { notFound, redirect } from "@tanstack/react-router";
import type { Params } from "./search-params.ts";

// The hero's username field sends this parameter to / when someone submits it before the page hydrates.
export const typedLoginParam = "user";

// The login someone typed, such as " @octocat ", or undefined when GitHub could have no such login.
export const typedLogin = (typed: string) => {
  const login = typed.trim().replace(/^@/, "");
  return isGitHubLogin(login) ? login : undefined;
};

// Where a login's stars live: /@login, the one address search engines and shared links know.
export const loginPage = (login: string) => ({ to: "/@{$login}" as const, params: { login } });

// The path of loginPage, for a plain link.
export const loginHref = (login: string) => `/@${login}`;

// A stars page answers only for a GitHub login.
export const guardLogin = (login: string) => {
  if (!isGitHubLogin(login)) throw notFound();
};

// /login was a login's address before /@login, so old links and search results move there for good, with their search.
export const movedLogin = (login: string, search: Params) => {
  guardLogin(login);
  throw redirect({ ...loginPage(login), search, replace: true, statusCode: 301 });
};

export const guardHome = (searchStr: string) => {
  const login = typedLogin(new URLSearchParams(searchStr).get(typedLoginParam) ?? "");
  if (login !== undefined) throw redirect({ ...loginPage(login), replace: true });
};
