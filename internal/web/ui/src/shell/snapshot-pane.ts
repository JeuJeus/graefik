// The snapshot dialog of the Wasm source: paste or choose a snapshot, load it.
import type { Page } from "./page.ts";
import type { Ref } from "./state.ts";

export const showSnapshotButton = (page: Page): void => {
  page.snapshotOpen.hidden = false;
};

const closeErrorOnClick = (page: Page): void => {
  page.snapshotErrorClose.addEventListener("click", () => {
    page.snapshotError.close();
  });
};

// reload draws the snapshot just stored in the state. The text is only held
// and handed to the module, never parsed here.
export const loadSnapshotOnClick = (page: Page, state: Ref, reload: () => Promise<boolean>): void => {
  closeErrorOnClick(page);
  page.snapshotOpen.addEventListener("click", () => {
    page.snapshot.showModal();
  });
  page.snapshotClose.addEventListener("click", () => {
    page.snapshot.close();
  });
  page.snapshotLoad.addEventListener("click", () => {
    loadText(page, state, reload);
  });
  page.snapshotFile.addEventListener("change", () => {
    const file = page.snapshotFile.files?.item(0);
    if (file === null || file === undefined) return;
    void file.text().then((text) => {
      page.snapshotText.value = text;
      loadText(page, state, reload);
    });
  });
};

const loadText = (page: Page, state: Ref, reload: () => Promise<boolean>): void => {
  state.current = { ...state.current, snapshot: page.snapshotText.value };
  page.snapshot.close();
  void reload().then((loaded) => {
    showErrorUnless(page, loaded);
  });
};

const showErrorUnless = (page: Page, loaded: boolean): void => {
  if (loaded) return;
  page.snapshotError.showModal();
};
