import { expect, test } from "@playwright/test";

import { type Navigable, openApp } from "./open.ts";

const networkChanged = new Error("page.goto: net::ERR_NETWORK_CHANGED at http://app/");
const refused = new Error("page.goto: net::ERR_CONNECTION_REFUSED at http://app/");
const unexpectedCall = new Error("one navigation too many");

// A page whose successive navigations end as listed (an error fails it, null
// works); `unused` gives what the test left over, so it shows how many
// navigations were made.
const pageNavigating = (outcomes: readonly (Error | null)[]): { readonly page: Navigable; readonly unused: () => readonly (Error | null)[] } => {
  const upcoming = outcomes.values();
  const page: Navigable = {
    goto: async () => {
      const next = upcoming.next();
      return next.done === true || next.value === null ? null : Promise.reject(next.value);
    },
  };
  return { page, unused: () => Array.from(upcoming) };
};

test("opens the app once when the navigation works", async () => {
  const { page, unused } = pageNavigating([null, unexpectedCall]);

  await openApp(page, "/");

  expect(unused()).toEqual([unexpectedCall]);
});

test("retries once when the network changed during the navigation", async () => {
  const { page, unused } = pageNavigating([networkChanged, null, unexpectedCall]);

  await openApp(page, "/");

  expect(unused()).toEqual([unexpectedCall]);
});

test("fails when the network changed during the retry as well", async () => {
  const { page, unused } = pageNavigating([networkChanged, networkChanged, unexpectedCall]);

  await expect(openApp(page, "/")).rejects.toBe(networkChanged);
  expect(unused()).toEqual([unexpectedCall]);
});

test("fails at once on any other error, without a retry", async () => {
  const { page, unused } = pageNavigating([refused, null]);

  await expect(openApp(page, "/")).rejects.toBe(refused);
  expect(unused()).toEqual([null]);
});
