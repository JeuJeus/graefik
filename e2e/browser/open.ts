import type { Page } from "@playwright/test";

export type Navigable = Pick<Page, "goto">;

// Chromium aborts a load when the host's network interfaces change meanwhile
// (Docker creating a bridge, a VPN); the app is fine, so that one is retried.
const isNetworkChange = (error: unknown): boolean => error instanceof Error && error.message.includes("net::ERR_NETWORK_CHANGED");

const toError = (reason: unknown): Error => (reason instanceof Error ? reason : new Error(String(reason)));

// Retried once only: any other failure, or a second change, stays visible.
export const openApp = async (page: Navigable, url: string): Promise<void> => {
  await page.goto(url).catch(async (error: unknown) => {
    await (isNetworkChange(error) ? page.goto(url) : Promise.reject(toError(error)));
  });
};
