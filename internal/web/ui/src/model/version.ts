// What the footer says about the running version, and where it may link.
import { isString, shaped } from "./checks.ts";

type VersionJSON = { readonly version: string };

const isVersionJSON = (value: unknown): value is VersionJSON => shaped({ version: isString })(value);

/** The version as shown; releaseNotes only for a release. */
export type VersionLabel = { readonly text: string; readonly releaseNotes?: string };

const releases = "https://github.com/JeuJeus/graefik/releases/tag/";

// A SemVer 2 release tag, optionally a pre-release: nothing that could leave the releases path.
const identifier = "(?:0|[1-9]\\d*)";
const preRelease = "(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?";
const releaseTag = new RegExp(`^v${identifier}\\.${identifier}\\.${identifier}${preRelease}$`);

const isRelease = (version: string): boolean => releaseTag.test(version);

export const versionLabel = (version: string): VersionLabel =>
  isRelease(version) ? { text: version, releaseNotes: releases + version } : { text: version };

/** The version in GET /api/version's answer, or undefined for any other shape. */
export const parseVersionJSON = (json: unknown): string | undefined =>
  isVersionJSON(json) && json.version !== "" ? json.version : undefined;
