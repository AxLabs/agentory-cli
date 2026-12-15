import type { WizardAnswers } from "../wizard.js";
export declare function generateA2AServer(answers: WizardAnswers): string;
/** Local development endpoint, used when no public A2A endpoint is configured. */
export declare const LOCAL_A2A_URL = "http://localhost:3000/a2a";
/**
 * The JSON-RPC URL advertised in the agent card.
 * Derived from the registered A2A endpoint's origin when it is a real public URL;
 * placeholders fall back to the local development server. The generated server
 * replaces it at runtime when PUBLIC_URL is set.
 */
export declare function resolveAgentCardUrl(a2aEndpoint: string | undefined): string;
export declare function generateAgentCard(answers: WizardAnswers): string;
/**
 * Generate A2A Client for testing the agent
 */
export declare function generateA2AClient(): string;
