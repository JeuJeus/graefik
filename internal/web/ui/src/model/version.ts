// What the footer says about the running version, and where it may link.

/** The version as shown; releaseNotes only for a release. */
export type VersionLabel = { readonly text: string; readonly releaseNotes?: string };

const releases = "https://github.com/JeuJeus/graefik/releases/tag/";

export const versionLabel = (version: string): VersionLabel => ({ text: version, releaseNotes: releases + version });
