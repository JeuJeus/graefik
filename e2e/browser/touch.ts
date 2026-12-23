// A phone or tablet. Firefox emulates no mobile browser (Playwright hangs
// resizing its page with isMobile), but touch alone already makes it a device
// without hover, which is what the page goes by.
export const touchScreen = {
  hasTouch: true,
  isMobile: async ({ browserName }: { readonly browserName: string }, use: (isMobile: boolean) => Promise<void>): Promise<void> => {
    await use(browserName !== "firefox");
  },
};
