// Pure: the /api/trace JSON contract, validated at the boundary.
import { type HopJSON, outcomeValues, type RouterStepJSON, type TraceJSON } from "./api.gen.ts";
import { isBoolean, isString, listOf, oneOf, optional, optionalStrings, shaped } from "./checks.ts";

// The JSON of GET /api/trace, one hop per entrypoint the request passes; its
// types are generated from the Go types (internal/response).
export type { HopJSON, OutcomeJSON, RouterStepJSON, TraceJSON } from "./api.gen.ts";

const isRouterStepJSON = shaped<RouterStepJSON>({ router: isString, middlewares: optionalStrings });

const isHopJSON = shaped<HopJSON>({
  entryPoint: isString,
  tls: optional(isBoolean),
  outcome: oneOf(outcomeValues),
  candidates: optionalStrings,
  tied: optionalStrings,
  precedenceOver: optionalStrings,
  entryPointMiddlewares: optionalStrings,
  routers: optional(listOf(isRouterStepJSON)),
  redirectedBy: optional(isString),
  rejectedBy: optional(isString),
  deniedEncodedCharacter: optional(isString),
  service: optional(isString),
  servers: optionalStrings,
});

const isTraceJSON = (value: unknown): value is TraceJSON => shaped<TraceJSON>({ hops: listOf(isHopJSON) })(value);

/** Validates untrusted JSON as the /api/trace shape; undefined if it isn't. */
export const parseTraceJSON = (value: unknown): TraceJSON | undefined => (isTraceJSON(value) ? value : undefined);
