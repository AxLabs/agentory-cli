import type { AgentService } from "./types.js";
export declare const REGISTRATION_SERVICE_NAME_MAX = 64;
export declare const REGISTRATION_SERVICE_ENDPOINT_MAX = 2048;
export declare const REGISTRATION_SERVICE_VERSION_MAX = 64;
export declare const REGISTRATION_OASF_TAXONOMY_ITEM_MAX = 256;
export declare const REGISTRATION_SERVICES_MAX = 20;
export declare const REGISTRATION_OASF_ITEMS_MAX = 50;
export declare function parseOasfTaxonomyInput(raw: string | undefined): string[];
/** Blank input is valid (no public service advertisement). Non-blank uses full endpoint rules. */
export declare function validateOptionalRegistrationServiceEndpoint(serviceName: string, endpoint: string): {
    ok: true;
} | {
    ok: false;
    message: string;
};
export declare function validateRegistrationServiceEndpoint(serviceName: string, endpoint: string): {
    ok: true;
} | {
    ok: false;
    message: string;
};
export declare function normalizeAgentServices(services: readonly AgentService[] | undefined): AgentService[];
/** Host placeholder in scaffolded endpoints. Registration refuses while any service still contains it. */
export declare const PUBLIC_HOST_PLACEHOLDER = "YOUR_PUBLIC_HOST";
export declare function defaultA2aAgentCardEndpoint(): string;
/** Services whose endpoint still contains the scaffolded public host placeholder. */
export declare function findPlaceholderServices(services: readonly AgentService[] | undefined): AgentService[];
export declare function describePlaceholderServices(services: readonly AgentService[]): string;
/** Throws before registration writes anything while a placeholder endpoint is configured. */
export declare function assertNoPlaceholderServices(services: readonly AgentService[] | undefined): void;
export declare function servicesMetadataEquals(actual: AgentService[], expected: AgentService[]): boolean;
